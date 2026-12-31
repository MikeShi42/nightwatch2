import { expect, test } from 'vitest';
import { Store } from '../src/store.ts';
import { tokenHistory } from '../src/usage.ts';

test('quarters add up to daily totals, through a reset', () => {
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
    store.addUsage(use, 39);
    store.addUsage(use, 40);
    store.addUsage({ ...use, agentId: 'inbox', agent: 'Mailroom' }, 40);
    store.addUsage(use, 41);
    expect(() => store.addUsage(use, 96)).toThrow();

    const through = '2026-12-29';
    store.clear();
    const history = tokenHistory(
      store.usage(day),
      store.usageQuarters(day, through),
      day,
      through,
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
