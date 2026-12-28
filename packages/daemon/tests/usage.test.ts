import { expect, test } from 'vitest';
import { tokenUse } from '../src/usage.ts';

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
