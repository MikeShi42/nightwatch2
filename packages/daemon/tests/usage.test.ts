import { expect, test } from 'vitest';
import { Store } from '../src/store.ts';
import { tokenHistory, tokenUse } from '../src/usage.ts';

test('tokens from before count under the same provider and model', () => {
  const row = {
    day: '2026-12-28',
    agentId: 'inbox',
    agent: 'Mailroom',
    input: 10,
    cached: 5,
    output: 1,
  };
  const { providers } = tokenUse(
    [
      { ...row, provider: 'openai-codex', model: 'gpt-6.2-sol' },
      { ...row, provider: 'chatgpt', model: 'ChatGPT, GPT-6.2 Sol' },
    ],
    { inbox: 'Mailroom' },
  );
  const twice = { input: 20, cached: 10, output: 2 };
  expect(providers).toEqual([
    {
      id: 'chatgpt',
      name: 'ChatGPT',
      ...twice,
      models: [{ name: 'GPT-6.2 Sol', ...twice }],
    },
  ]);
});

test('recovered and live quarters preserve daily totals through a reset', () => {
  const store = new Store(':memory:');
  try {
    const day = '2026-12-28';
    const counts = { input: 10, cached: 5, output: 1 };
    const use = {
      day,
      agentId: 'main',
      agent: 'Main',
      provider: 'ollama',
      model: 'Test model',
      ...counts,
    };
    store.addUsage(use);
    const tracked = store.startUsageQuarters({ day, quarter: 40 }, () => [
      { day, quarter: 39, ...counts },
    ]);
    store.addUsage(use, 40);
    store.addUsage({ ...use, agentId: 'inbox', agent: 'Mailroom' }, 40);
    store.addUsage(use, 41);
    expect(() => store.addUsage(use, 96)).toThrow();

    const through = '2026-12-29';
    store.clear();
    expect(
      store.startUsageQuarters({ day: through, quarter: 0 }, () => {
        throw new Error('Recovery should already be complete.');
      }),
    ).toEqual(tracked);
    const history = tokenHistory(
      store.usage(day),
      store.usageQuarters(day, through),
      day,
      through,
      tracked,
    );
    expect(history.days).toEqual([
      {
        day,
        total: 64,
        quarters: [
          { quarter: 39, ...counts },
          { quarter: 40, input: 20, cached: 10, output: 2 },
          { quarter: 41, ...counts },
        ],
      },
    ]);
  } finally {
    store.close();
  }
});
