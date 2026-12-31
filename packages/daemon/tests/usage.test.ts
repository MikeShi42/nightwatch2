import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startHarness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';
import { Store } from '../src/store.ts';

const counts = { input: 10, cached: 5, output: 1 };
const twice = { input: 20, cached: 10, output: 2 };

test('model calls add up by model, quarter and run', () => {
  const store = new Store(':memory:');
  try {
    const at = (hour: number, minute: number) =>
      new Date(2026, 11, 28, hour, minute).getTime();
    const call = {
      runId: null,
      agentId: 'inbox',
      agent: 'Inbox',
      provider: 'ollama',
      model: 'Test model',
      ...counts,
    };
    store.addCall({ ...call, at: at(0, 0) - 1 });
    store.addCall({ ...call, at: at(9, 59), runId: 'first' });
    store.addCall({ ...call, at: at(10, 0), runId: 'first' });
    store.addCall({ ...call, at: at(10, 14), agent: 'Mailroom' });

    expect(store.usage(at(10, 0))).toEqual([
      {
        agentId: 'inbox',
        agent: 'Mailroom',
        provider: 'ollama',
        model: 'Test model',
        ...twice,
      },
    ]);
    expect(store.usageByDay(at(0, 0))).toEqual([
      {
        day: '2026-12-28',
        quarters: [
          { quarter: 39, ...counts },
          { quarter: 40, ...twice },
        ],
      },
    ]);
    expect(store.usageByDay(0)).toHaveLength(2);
    expect(store.runTokens('first')).toBe(32);
    expect(store.runTokens('second')).toBe(0);

    store.forgetAgent('inbox');
    store.clear();
    expect(store.usageByDay(0)).toHaveLength(2);
  } finally {
    store.close();
  }
});

test('a run counts its own calls, and usage outlives the agent', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  await h.daemon.idle();
  const { agentId } = await h.api.createAgent({ job: 'watch the bike' });
  const used = async () => {
    const { agents } = await h.api.usage({ days: null });
    const own = agents.find(({ id }) => id === agentId);
    return own ? own.input + own.cached + own.output : 0;
  };
  const runTokens = () => {
    using db = new DatabaseSync(join(h.data, 'nightwatch.sqlite'));
    const row = db
      .prepare(
        `SELECT sum(input + cached + output) AS tokens FROM model_calls
         WHERE run_id = (SELECT id FROM runs WHERE agent_id = ?)`,
      )
      .get(agentId);
    return Number(row?.tokens);
  };

  h.model.script('Watch the bike', 'It’s $1,180 today.', 'Still $1,180.');
  const before = await used();
  await h.api.runAgent({ agentId });
  await h.daemon.idle();
  const afterRun = await used();
  expect(runTokens()).toBeGreaterThan(0);
  expect(runTokens()).toBe(afterRun - before);

  await h.api.send({ agentId, text: 'And now?' });
  await h.daemon.idle();
  const afterChat = await used();
  expect(afterChat).toBeGreaterThan(afterRun);
  expect(runTokens()).toBe(afterRun - before);

  await h.api.archiveAgent({ agentId });
  await h.api.deleteAgent({ agentId });
  await h.daemon.idle();
  expect(await used()).toBe(afterChat);
});
