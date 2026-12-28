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
  rows: UsageRow[],
  names: Record<string, string>,
): TokenUse => ({
  providers: mostFirst(
    [...Map.groupBy(rows, row => row.provider)].map(([id, own]) => ({
      id,
      name: providers[id] ?? id,
      ...add(own),
      models: mostFirst(
        [...Map.groupBy(own, row => row.model)].map(([model, each]) => ({
          // Its provider is said already.
          name: model.replace(/^(ChatGPT|Gemini), /, ''),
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
        (own.at(-1)?.agent ? `${own.at(-1)?.agent ?? ''}, removed` : 'Other'),
      ...add(own),
    })),
  ),
});
