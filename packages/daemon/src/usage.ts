import {
  totalTokens,
  type TokenCount,
  type TokenHistory,
  type TokenUse,
} from '@nightwatch/shared';
import type { UsageQuarter, UsageRow } from './store.ts';
import { dayOf } from './nights.ts';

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

export const sumTokenCounts = (rows: TokenCount[]): TokenCount => ({
  input: rows.reduce((sum, row) => sum + row.input, 0),
  cached: rows.reduce((sum, row) => sum + row.cached, 0),
  output: rows.reduce((sum, row) => sum + row.output, 0),
});
const mostFirst = <T extends TokenCount>(list: T[]) =>
  list.sort((a, b) => totalTokens(b) - totalTokens(a));

export function tokenHistory(
  rows: UsageRow[],
  quarters: UsageQuarter[],
  from: string,
  through: string,
  trackingFrom: TokenHistory['trackingFrom'],
): TokenHistory {
  const days = new Map<string, TokenHistory['days'][number]>();
  for (const { day, ...row } of rows) {
    if (day > through) continue;
    const daily = days.get(day) ?? { day, total: 0, quarters: [] };
    daily.total += totalTokens(row);
    days.set(day, daily);
  }
  for (const { day, ...quarter } of quarters) {
    const daily = days.get(day);
    if (daily) daily.quarters.push(quarter);
  }
  return { from, through, trackingFrom, days: [...days.values()] };
}

export function usageQuarterAt(
  time: number,
): Pick<UsageQuarter, 'day' | 'quarter'> {
  const local = new Date(time);
  return {
    day: dayOf(time),
    quarter: local.getHours() * 4 + Math.floor(local.getMinutes() / 15),
  };
}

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
