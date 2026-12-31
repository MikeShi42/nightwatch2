import {
  totalTokens,
  type TokenCount,
  type TokenUse,
} from '@nightwatch/shared';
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

const sumTokenCounts = (rows: TokenCount[]): TokenCount => ({
  input: rows.reduce((sum, row) => sum + row.input, 0),
  cached: rows.reduce((sum, row) => sum + row.cached, 0),
  output: rows.reduce((sum, row) => sum + row.output, 0),
});
const mostFirst = <T extends TokenCount>(list: T[]) =>
  list.sort((a, b) => totalTokens(b) - totalTokens(a));

/** The same tokens, once by where they were used and once by whom. */
export const tokenUse = (
  rows: UsageRow[],
  names: Record<string, string>,
): TokenUse => {
  return {
    providers: mostFirst(
      [...Map.groupBy(rows, row => row.provider)].map(([id, own]) => ({
        id,
        name: providers[id] ?? id,
        ...sumTokenCounts(own),
        // Its provider is said already.
        models: mostFirst(
          [
            ...Map.groupBy(own, row =>
              row.model.replace(/^(ChatGPT|Gemini), /, ''),
            ),
          ].map(([model, each]) => ({
            name: model,
            ...sumTokenCounts(each),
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
        ...sumTokenCounts(own),
      })),
    ),
  };
};
