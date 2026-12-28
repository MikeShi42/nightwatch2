import type { TokenCount, TokenUse } from '@nightwatch/shared';
import type { UsageRow } from './store.ts';

const providers: Record<string, string> = {
  nightwatch: 'Nightwatch',
  ollama: 'Ollama',
  omlx: 'oMLX',
  splash: 'Splash',
  lmstudio: 'LM Studio',
  server: 'Your own server',
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
};

/**
 * Chats from before tokens were counted by day use Pi's names for the clouds,
 * and a model's id in place of its name.
 */
const piNames: Record<string, string> = {
  'openai-codex': 'chatgpt',
  google: 'gemini',
};
const inOurWords = (row: UsageRow): UsageRow => {
  const provider = piNames[row.provider];
  if (!provider) return row;
  const model = row.model
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
    .replace(/^Gpt /, 'GPT-');
  return { ...row, provider, model };
};

const add = (rows: UsageRow[]): TokenCount => ({
  input: rows.reduce((sum, row) => sum + row.input, 0),
  cached: rows.reduce((sum, row) => sum + row.cached, 0),
  output: rows.reduce((sum, row) => sum + row.output, 0),
});
const all = ({ input, cached, output }: TokenCount) => input + cached + output;
const mostFirst = <T extends TokenCount>(list: T[]) =>
  list.sort((a, b) => all(b) - all(a));

/** The same tokens, once by where they were used and once by whom. */
export const tokenUse = (
  stored: UsageRow[],
  names: Record<string, string>,
): TokenUse => {
  const rows = stored.map(inOurWords);
  return {
    providers: mostFirst(
      [...Map.groupBy(rows, row => row.provider)].map(([id, own]) => ({
        id,
        name: providers[id] ?? id,
        ...add(own),
        // Its provider is said already.
        models: mostFirst(
          [
            ...Map.groupBy(own, row =>
              row.model.replace(/^(ChatGPT|Gemini), /, ''),
            ),
          ].map(([model, each]) => ({
            name: model,
            ...add(each),
          })),
        ),
      })),
    ),
    agents: mostFirst(
      [...Map.groupBy(rows, row => row.agentId)].map(([id, own]) => ({
        id,
        name:
          names[id] ??
          (own.at(-1)?.agent ? `${own.at(-1)?.agent ?? ''}, deleted` : 'Other'),
        ...add(own),
      })),
    ),
  };
};
