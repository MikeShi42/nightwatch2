import { ModelEffortSchema, type ModelEffort } from '@nightwatch/shared';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { parseArgs } from 'node:util';
import { evalModel } from './model.ts';
import { buildApp, pictureOf } from './open.ts';
import { checkModel, runLive } from './runner.ts';
import { judgedCases, type JudgedCase } from './scenarios/judged.ts';
import { traceOf } from './trace.ts';
import { judge, type Judgment } from './verdict.ts';

/** Exact models, so scores from different days can be compared. */
const agentModel = 'chatgpt/gpt-6.2-sol';
const judgeModel = 'claude-opus-5-6';

const usage = `Usage: pnpm eval:judge [scenario…] [options]

Runs scenarios with made-up accounts on a live model, then has Claude judge
each run. Without a name, it runs them all:
${judgedCases.map(({ name }) => `  ${name}`).join('\n')}

  --model <provider/id>   The model the agents use, as in pnpm eval:live
                          (default: ${agentModel}).
  --effort <level>        How hard it thinks, such as low (default: up to the model).
  --times <number>        Runs of each scenario (default: 1).
  --together <number>     Runs at the same time (default: 5 on ChatGPT, or 1,
                          because a model on this Mac answers one at a time).
  --judge <model>         The Claude model that judges, by its exact ID
                          (default: ${judgeModel}).
`;

interface Models {
  model: string;
  effort: ModelEffort | undefined;
  judge: string;
}

/** verdict.json, or why there is none. */
interface Judged {
  models: Models;
  seconds: number;
  error: string | null;
  judgment: Judgment | string;
}

interface Result extends Judged {
  test: JudgedCase;
  folder: string;
}

const root = join(import.meta.dirname, 'results');

function report(results: Result[], { model, effort, judge: by }: Models) {
  const lines: string[] = [
    `Agents: ${model}, ${effort ?? 'default'} effort. Judge: ${by}.`,
    '',
  ];
  for (const test of new Set(results.map(result => result.test))) {
    const runs = results.filter(result => result.test === test);
    const judged = runs.flatMap(({ judgment, folder }) =>
      typeof judgment === 'string' ? [] : [{ judgment, folder }],
    );
    const clean = judged.filter(({ judgment }) =>
      judgment.verdicts.every(({ verdict }) => verdict === 'pass'),
    );
    lines.push(
      `## ${test.name}: ${clean.length} of ${runs.length} runs passed everything`,
      '',
    );
    test.expect.forEach((expected, index) => {
      const each = judged.flatMap(({ judgment, folder }) => {
        const verdict = judgment.verdicts[index];
        return verdict ? [{ ...verdict, folder }] : [];
      });
      const passed = each.filter(({ verdict }) => verdict === 'pass').length;
      lines.push(`- ${passed}/${each.length} ${expected}`);
      for (const { verdict, evidence, folder } of each)
        if (verdict !== 'pass')
          lines.push(
            `  - **${verdict}** in ${relative(root, folder)}: ${evidence}`,
          );
    });
    for (const { judgment, folder } of judged)
      for (const problem of judgment.other)
        lines.push(`- Also, in ${relative(root, folder)}: ${problem}`);
    for (const { judgment, folder } of runs)
      if (typeof judgment === 'string')
        lines.push(`- Not judged, ${relative(root, folder)}: ${judgment}`);
    lines.push('');
  }
  return lines.join('\n');
}

/** Runs one scenario and has it judged. Agents allow one runtime a process. */
async function runOne(test: JudgedCase, folder: string, models: Models) {
  await mkdir(folder, { recursive: true });
  await runLive([test], models.model, {
    effort: models.effort,
    async finished(_, { harness, error, seconds }) {
      const trace = await traceOf(harness, test.agent);
      await writeFile(join(folder, 'trace.md'), trace);
      await pictureOf(harness, test.name, test.agent, join(folder, 'chat.png'));
      console.log('Judging…');
      const run = { trace, error, folder, start: test.start };
      const judged: Judged = {
        models,
        seconds,
        error,
        judgment: await judge(test, run, models.judge).catch(String),
      };
      await writeFile(
        join(folder, 'verdict.json'),
        `${JSON.stringify(judged, null, 2)}\n`,
      );
    },
  });
}

/** Does the same in a process of its own, and says which run each line is from. */
async function runApart(
  test: JudgedCase,
  folder: string,
  models: Models,
): Promise<Result> {
  const child = spawn(
    process.execPath,
    [
      ...[import.meta.filename, test.name],
      ...['--into', folder],
      ...['--model', models.model],
      ...(models.effort ? ['--effort', models.effort] : []),
      ...['--judge', models.judge],
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const show = async (stream: Readable) => {
    for await (const line of createInterface({ input: stream }))
      if (line.trim()) console.log(`${basename(folder)}: ${line.trim()}`);
  };
  await Promise.all([
    show(child.stdout),
    show(child.stderr),
    once(child, 'close'),
  ]);
  const judged = await readFile(join(folder, 'verdict.json'), 'utf8').then(
    text => JSON.parse(text) as Judged,
    () => ({
      models,
      seconds: 0,
      error: null,
      judgment: 'The run didn’t finish.',
    }),
  );
  return { test, folder, ...judged };
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      model: { type: 'string', default: agentModel },
      effort: { type: 'string' },
      times: { type: 'string', default: '1' },
      together: { type: 'string' },
      judge: { type: 'string', default: judgeModel },
      // Only for the processes this starts.
      into: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const unknown = positionals.filter(
    wanted => !judgedCases.some(({ name }) => name === wanted),
  );
  if (unknown.length)
    throw new Error(`No scenario called ${unknown.join(', ')}.\n\n${usage}`);
  const cases = judgedCases.filter(
    ({ name }) => !positionals.length || positionals.includes(name),
  );
  const { model, into: folder } = values;
  evalModel(model);
  if (!/^claude-.*\d$/.test(values.judge))
    throw new Error(`Name the exact judge, such as ${judgeModel}.`);
  const levels = ModelEffortSchema.options;
  const effort = levels.find(level => level === values.effort);
  if (values.effort !== undefined && !effort)
    throw new Error(`--effort is one of ${levels.join(', ')}.`);
  const models: Models = {
    model,
    effort,
    judge: values.judge,
  };
  if (folder) {
    for (const test of cases) await runOne(test, folder, models);
    return;
  }

  const times = Number(values.times);
  const together = Number(
    values.together ?? (model.startsWith('chatgpt/') ? 5 : 1),
  );
  for (const number of [times, together])
    if (!Number.isInteger(number) || number < 1)
      throw new Error('--times and --together take a whole number from 1.');
  await checkModel(model);
  await buildApp();
  const batch = join(
    root,
    new Date().toISOString().slice(0, 19).replaceAll(':', '-'),
  );
  const waiting = Array.from({ length: times }, (_, index) =>
    cases.map(test => ({
      test,
      folder: join(batch, `${test.name}-${index + 1}`),
    })),
  ).flat();
  const results: Result[] = [];
  const work = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift())
      results.push(await runApart(next.test, next.folder, models));
  };
  await Promise.all(Array.from({ length: together }, work));

  results.sort((a, b) => a.folder.localeCompare(b.folder));
  const text = report(results, models);
  await writeFile(join(batch, 'report.md'), text);
  console.log(`\n${text}\nSaved in ${relative(process.cwd(), batch)}`);
  const passed = results.every(
    ({ judgment }) =>
      typeof judgment !== 'string' &&
      judgment.verdicts.every(({ verdict }) => verdict === 'pass'),
  );
  if (!passed) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
