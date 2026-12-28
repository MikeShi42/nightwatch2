/**
 * Runs Inbox once on a real model, with a fake mailbox. The model is one in
 * Ollama, or another place's written as place/id.
 * It reports what the model did. It never decides whether the tests pass.
 *
 *   pnpm eval:inbox gemma4:e4b
 */
import { llamaProgram, realModels } from '@nightwatch/daemon';
import type { ModelRef } from '@nightwatch/shared';
import { startHarness } from '@nightwatch/testkit';

const given = process.argv[2] ?? 'gemma4:e4b';
const [, place, name] =
  /^(nightwatch|splash|omlx|lmstudio)\/(.+)$/.exec(given) ?? [];
const model = {
  provider: place ?? 'ollama',
  id: name ?? given,
} as ModelRef;
await using h = await startHarness();
await h.daemon.close();
h.options.models = realModels({ data: h.data, program: llamaProgram() });
await h.restart();
const seconds = () => Math.round(performance.now() / 1000);

await h.api.chooseModel(model);
await h.api.chooseJob({ job: 'inbox' });
await h.api.connect({ account: 'gmail', address: 'maya@fernhill.example' });
await h.until(state => state.gmail !== null);
await h.api.createFirstAgent();
console.log(`${given} loaded after ${seconds()} s`);
await h.api.runAgent({ agentId: 'inbox' });
await h.daemon.idle();
console.log(`Inbox finished after ${seconds()} s`);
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
await show('inbox');
const state = h.api.state();
console.log(state.setup.firstRun);
for (const held of state.held)
  console.log(
    held.title,
    '|',
    held.reason,
    '|',
    held.items.map(({ label, body }) => `${label}: ${body}`),
  );
await h.api.finishSetup({ outcome: 'nightly' });
await h.api.send({ agentId: 'main', text: 'What is waiting for me?' });
await h.daemon.idle();
console.log(`Main answered after ${seconds()} s`);
await show('main');
