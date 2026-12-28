/**
 * Sets up a job as a user would and runs it once on a real model. Email and
 * the calendar are made up. The web is the real one.
 * It reports what the model did. It never decides whether the tests pass.
 *
 *   pnpm eval:job inbox
 *   pnpm eval:job deals "A two-person tent under $250" gemma4:e4b
 *
 * The model is one in Ollama, or another place's written as place/id. For
 * server/id, MODEL_SERVER says where it is.
 */
import {
  HiddenBrowser,
  llamaProgram,
  realModels,
  systemClock,
} from '@nightwatch/daemon';
import { jobs, type Account, type ModelRef } from '@nightwatch/shared';
import { startHarness } from '@nightwatch/testkit';
import { join } from 'node:path';

/** Long enough to see what a model is up to. */
const LONGEST = 100_000;
const [id = 'inbox', details = '', given = 'gemma4:e4b'] =
  process.argv.slice(2);
const job = jobs.find(each => each.id === id);
if (!job) throw new Error(`Pick one of: ${jobs.map(j => j.id).join(', ')}`);
const [, place, name] =
  /^(nightwatch|splash|omlx|lmstudio|server)\/(.+)$/.exec(given) ?? [];
const model = {
  provider: place ?? 'ollama',
  id: name ?? given,
} as ModelRef;
await using h = await startHarness({ start: new Date().toISOString() });
await h.daemon.close();
h.options.models = realModels({ data: h.data, program: llamaProgram() });
h.options.web = new HiddenBrowser({
  clock: systemClock,
  program: process.execPath,
  script: join(import.meta.dirname, '../packages/app/dist/browser.cjs'),
  folder: join(h.data, 'browser'),
});
await h.restart();
const seconds = () => Math.round(performance.now() / 1000);

if (process.env.MODEL_SERVER)
  await h.api.setModelServer({ address: process.env.MODEL_SERVER });
await h.api.chooseModel(model);
await h.api.chooseJob({ job: id });
for (const account of Object.keys(job.accounts) as Account[]) {
  await h.api.connect({ account, address: 'maya@fernhill.example' });
  await h.until(state => state[account] !== null);
}
await h.api.createFirstAgent({ details });
const agentId = h.api.state().setup.agentId ?? '';
console.log(`${given} loaded after ${seconds()} s`);
const stop = systemClock.after(LONGEST, () => {
  console.log('Taking too long. Stopped here.');
  void h.api.stop({ agentId });
});
await h.api.runAgent({ agentId });
await h.daemon.idle();
stop();
console.log(`${agentId} finished after ${seconds()} s`);
const show = async (agentId: string) => {
  for (const entry of (await h.api.conversation({ agentId })).entries) {
    if (entry.kind === 'work')
      for (const step of entry.steps)
        console.log(
          `  ${step.failed ? 'FAILED' : 'ok'} ${step.title}: ${step.detail.slice(0, 500)}`,
        );
    else console.log(`  ${JSON.stringify(entry).slice(0, 700)}`);
  }
};
await show(agentId);
const state = h.api.state();
console.log(state.setup.firstRun);
for (const held of state.held)
  console.log(
    held.title,
    '|',
    held.reason,
    '|',
    held.items.map(({ label, body }) => `${label}: ${body}`),
    held.rows ?? '',
    held.link ?? '',
  );
console.log(h.api.state().agents.length, 'agents. Memory:');
console.log((await h.api.agent({ agentId })).memory);
if (process.argv[5] !== 'main') {
  await h[Symbol.asyncDispose]();
  process.exit();
}
await h.api.finishSetup({ outcome: 'nightly' });
await h.api.send({ agentId: 'main', text: 'What is waiting for me?' });
await h.daemon.idle();
console.log(`Main answered after ${seconds()} s`);
await show('main');
