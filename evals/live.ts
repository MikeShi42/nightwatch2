import { jobs } from '@nightwatch/shared';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { runLive, type EvalCase } from './runner.ts';
import { approvalCases } from './scenarios/approval.ts';
import { jobCase } from './scenarios/job.ts';
import { promptCase } from './scenarios/prompt.ts';

const usage = `Usage: pnpm eval:live <scenario> [options]

  prompt "Text for the agent"   Send a prompt with fake accounts.
  job                           Run an existing starter-job eval.
  approval                      Run the edit and approval eval.
  ./path/to/scenario.ts         Load a scenario module.

  --model <provider/id>         Defaults to the only installed Splash model.
                                A bare model ID uses Ollama. For server/id, set MODEL_SERVER.
                                Use chatgpt for the recommended ChatGPT model, or chatgpt/id.
  --job <id>                    Starter job for prompt or job (default: inbox).
  --details <text>               Details for the starter job.
  --agent <main|job|id>          Prompt recipient (default: main). Use job for the starter agent.
  --expect <text>                Check that the prompt reply contains this text. Can repeat.
  --main                        Ask Main what is waiting after a job run.
  --decision <approve|decline|both>  Decision for the approval case (default: approve).
  --open                        Review each finished run in the app. Close its window to go on.
  --list                        List built-in scenarios and starter jobs.
`;

function isEvalCase(value: unknown): value is EvalCase {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    typeof value.name === 'string' &&
    'run' in value &&
    typeof value.run === 'function'
  );
}

async function loadCases(file: string): Promise<EvalCase[]> {
  const module = (await import(pathToFileURL(resolve(file)).href)) as {
    default?: unknown;
  };
  const value = module.default;
  const cases: unknown[] = Array.isArray(value) ? value : [value];
  if (!cases.length || !cases.every(isEvalCase))
    throw new Error(
      `${file} must export an EvalCase or an array of EvalCases as its default export.`,
    );
  return cases;
}

async function main() {
  const {
    positionals: [name, input, ...extra],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      model: { type: 'string' },
      job: { type: 'string', default: 'inbox' },
      details: { type: 'string', default: '' },
      agent: { type: 'string', default: 'main' },
      expect: { type: 'string', multiple: true, default: [] },
      main: { type: 'boolean', default: false },
      decision: { type: 'string', default: 'approve' },
      open: { type: 'boolean', default: false },
      list: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || (!name && !values.list)) {
    console.log(usage);
    return;
  }
  if (values.list) {
    console.log('Scenarios: prompt, job, approval');
    console.log(`Starter jobs: ${jobs.map(job => job.id).join(', ')}`);
    return;
  }
  if (extra.length || (input && name !== 'prompt' && name !== 'approval'))
    throw new Error(
      'Unexpected positional argument. See pnpm eval:live --help.',
    );

  let tests: EvalCase[];
  switch (name) {
    case 'prompt':
      if (!input?.trim())
        throw new Error('Pass a prompt as a quoted argument.');
      tests = [
        promptCase({
          text: input,
          job: values.job,
          details: values.details,
          agent: values.agent,
          expected: values.expect,
        }),
      ];
      break;
    case 'job':
      tests = [jobCase(values.job, values.details, values.main)];
      break;
    case 'approval':
      tests = approvalCases(values.decision);
      break;
    default:
      if (!name || !/\.[cm]?[jt]s$/.test(name))
        throw new Error(
          `Unknown scenario ${name ?? ''}. See pnpm eval:live --list or pass a scenario file.`,
        );
      tests = await loadCases(name);
  }
  const model = values.model ?? (name === 'approval' ? input : undefined);
  if (!(await runLive(tests, model, { open: values.open })))
    process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
