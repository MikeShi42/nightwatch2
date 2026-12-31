import {
  HiddenBrowser,
  llamaProgram,
  realModels,
  systemClock,
} from '@nightwatch/daemon';
import {
  jobs,
  type Account,
  type ModelEffort,
  type ModelGroup,
  type ModelRef,
} from '@nightwatch/shared';
import { startHarness, type Harness } from '@nightwatch/testkit';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { borrowChatGpt } from './chatgpt.ts';
import { evalModel } from './model.ts';
import { buildApp, openInApp } from './open.ts';
import { withProgress } from './progress.ts';

export interface EvalContext {
  harness: Harness;
  setupJob: (jobId?: string, details?: string) => Promise<string>;
  settle: (phase: string) => Promise<void>;
  check: (ok: boolean, label: string) => boolean;
}

/** Takes what it needs from a finished run, before its workspace is deleted. */
export type Finished = (
  test: EvalCase,
  run: { harness: Harness; error: string | null; seconds: number },
) => Promise<void>;

interface RunOptions {
  /** Shows each finished run in the app. */
  open?: boolean;
  /** How hard the model named here should think. Its own default otherwise. */
  effort?: ModelEffort | undefined;
  /** Takes the finished run instead of printing its trace. The app must be built. */
  finished?: Finished;
}

export interface EvalCase {
  name: string;
  start?: string;
  realWeb?: boolean;
  /** Whose chat the app opens on. Main unless set. */
  agent?: string;
  /** Used unless another is named. */
  model?: ModelRef | null;
  /** Fills the workspace before the real model is connected. */
  prepare?(harness: Harness): Promise<void>;
  run(context: EvalContext): Promise<void>;
}

function pickModel(groups: ModelGroup[], given: ModelRef | undefined) {
  const installed =
    groups.find(group => group.provider === 'splash')?.models ?? [];
  const [only] = installed;
  const ref: ModelRef | undefined =
    given ??
    (installed.length === 1 && only
      ? { provider: 'splash', id: only.id }
      : undefined);
  if (!ref) {
    const choices = installed.map(({ id }) => `splash/${id}`).join(', ');
    throw new Error(
      choices
        ? `Choose a Splash model: ${choices}`
        : 'No Splash model found. Install one or pass a model ID.',
    );
  }
  const group = groups.find(({ provider }) => provider === ref.provider);
  if (group?.canStart)
    throw new Error(
      `${group.name} isn’t running, and evals don’t start servers. Start it first.`,
    );
  const model = group?.models.find(({ id }) => id === ref.id);
  if (model?.ready !== 'yes')
    throw new Error(
      `${ref.provider}/${ref.id} is not available to run. Choose an installed model.`,
    );
  return ref;
}

/** Says what's wrong with a model on this Mac before a batch of runs starts. */
export async function checkModel(given: string) {
  const wanted = evalModel(given);
  if (wanted.provider === 'chatgpt') return;
  const models = realModels({
    data: tmpdir(),
    program: llamaProgram(),
    secrets: {
      read: () => Promise.resolve(undefined),
      write: () => Promise.resolve(),
    },
    startServers: false,
  });
  const settings = {
    models: [],
    modelServer: process.env.MODEL_SERVER ?? null,
  };
  try {
    const { groups } = await models.list(settings);
    await models.open(pickModel(groups, wanted), settings);
  } finally {
    await models.close();
  }
}

async function chooseModel(h: Harness, given: ModelRef | undefined) {
  const { groups } = await h.api.models();
  const ref = pickModel(groups, given);
  console.log(
    `Loading ${ref.provider}/${ref.id}${ref.effort ? `, ${ref.effort} effort` : ''}…`,
  );
  await h.api.chooseModel(ref);
}

async function setupJob(h: Harness, jobId = 'inbox', details = '') {
  const job = jobs.find(each => each.id === jobId);
  if (!job)
    throw new Error(`Pick one of: ${jobs.map(each => each.id).join(', ')}`);
  await h.api.chooseJob({ job: jobId });
  for (const account of Object.keys(job.accounts) as Account[]) {
    await h.api.connect({ account, address: 'maya@fernhill.example' });
    await h.until(state => state[account] !== null);
  }
  await h.api.createFirstAgent({ details });
  const agentId = h.api.state().setup.agentId;
  if (!agentId) throw new Error(`The ${jobId} agent was not created.`);
  return agentId;
}

/** Only for a run that is stuck. Research can take a real agent many minutes. */
const turnTimeout = 30 * 60_000;

async function settle(h: Harness, phase: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      h.daemon.idle(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                `${phase} timed out after ${turnTimeout / 60_000} minutes.`,
              ),
            ),
          turnTimeout,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function showTrace(h: Harness) {
  for (const { id, name } of h.api.state().agents) {
    const { entries } = await h.api.conversation({ agentId: id });
    if (!entries.length) continue;
    console.log(`\n${name} trace`);
    for (const entry of entries) {
      if (entry.kind === 'work') {
        if (entry.cause) console.log(`  ${entry.cause}`);
        for (const step of entry.steps)
          console.log(
            `  ${step.failed ? 'FAILED ' : ''}${step.title} ${step.detail.slice(0, 500)}`,
          );
      } else if (
        entry.kind === 'user' ||
        entry.kind === 'agent' ||
        entry.kind === 'error' ||
        entry.kind === 'note'
      )
        console.log(`  ${entry.kind}: ${entry.text.slice(0, 500)}`);
    }
  }
}

async function runCase(
  test: EvalCase,
  model: string | undefined,
  { open = false, effort, finished }: RunOptions,
) {
  const started = performance.now();
  const ref = model
    ? { ...evalModel(model), ...(effort ? { effort } : {}) }
    : (test.model ?? undefined);
  const modelSecrets =
    ref?.provider === 'chatgpt' ? await borrowChatGpt() : undefined;
  await using h = await startHarness({
    serve: open || finished !== undefined,
    ...(test.start ? { start: test.start } : {}),
  });
  await test.prepare?.(h);
  await h.daemon.close();
  h.options.models = realModels({
    data: h.data,
    program: llamaProgram(),
    secrets: modelSecrets ?? h.options.servers.secrets,
    // Each run would load its own copy of the model. They share one instead.
    startServers: false,
  });
  if (test.realWeb)
    h.options.web = new HiddenBrowser({
      clock: systemClock,
      program: process.execPath,
      script: join(import.meta.dirname, '../packages/app/dist/browser.cjs'),
      folder: join(h.data, 'browser'),
    });
  await h.restart();
  if (process.env.MODEL_SERVER)
    await h.api.setModelServer({ address: process.env.MODEL_SERVER });
  await withProgress(h, () => chooseModel(h, ref));
  const ready = performance.now();
  console.log(`Model ready in ${Math.round((ready - started) / 1000)} s`);

  let checks = 0;
  let failures = 0;
  let problem: string | null = null;
  try {
    const context: EvalContext = {
      harness: h,
      setupJob: (id, details) => setupJob(h, id, details),
      settle: phase => settle(h, phase),
      check(ok, label) {
        checks++;
        if (!ok) failures++;
        console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
        return ok;
      },
    };
    await withProgress(h, () => test.run(context));
  } catch (error) {
    failures++;
    checks++;
    problem = error instanceof Error ? error.message : String(error);
    console.error('FAIL', problem);
  }
  const seconds = Math.round((performance.now() - ready) / 1000);
  if (finished) await finished(test, { harness: h, error: problem, seconds });
  else await showTrace(h);
  const result = checks
    ? `${checks - failures}/${checks} checks passed`
    : 'Trace only';
  console.log(`${result} in ${seconds} s`);
  if (open) await openInApp(h, test.name, test.agent);
  return failures === 0;
}

export async function runLive(
  tests: readonly EvalCase[],
  model?: string,
  options: RunOptions = {},
) {
  if (options.open) await buildApp();
  let passed = true;
  for (const test of tests) {
    console.log(`\n=== ${test.name} ===`);
    try {
      if (!(await runCase(test, model, options))) passed = false;
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      passed = false;
    }
  }
  return passed;
}
