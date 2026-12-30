import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { totalTokens } from '@nightwatch/shared';
import type { UsageQuarter, UsageRow } from './store.ts';
import { sumTokenCounts, usageQuarterAt } from './usage.ts';

function conversationQuarters(path: string): UsageQuarter[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    // Flue stores model replies in entries for both agents and their helpers.
    // Read only usage metadata. A reply's timestamp is in milliseconds.
    const replies = db.prepare(`
      SELECT json_extract(reply.value, '$.timestamp') AS time,
             json_extract(reply.value, '$.usage.input') +
               coalesce(json_extract(reply.value, '$.usage.cacheWrite'), 0) AS input,
             coalesce(json_extract(reply.value, '$.usage.cacheRead'), 0) AS cached,
             json_extract(reply.value, '$.usage.output') AS output
      FROM entries, json_each(entries.record, '$.model') AS reply
      WHERE reply.type = 'object'
        AND json_extract(reply.value, '$.role') = 'assistant'
    `);
    const quarters = new Map<string, UsageQuarter>();
    for (const { time, input, cached, output } of replies.iterate()) {
      if (
        typeof time !== 'number' ||
        !Number.isSafeInteger(time) ||
        time <= 0 ||
        typeof input !== 'number' ||
        !Number.isSafeInteger(input) ||
        input < 0 ||
        typeof cached !== 'number' ||
        !Number.isSafeInteger(cached) ||
        cached < 0 ||
        typeof output !== 'number' ||
        !Number.isSafeInteger(output) ||
        output < 0 ||
        input + cached + output === 0
      )
        continue;
      const { day, quarter } = usageQuarterAt(time);
      const key = `${day}/${quarter}`;
      const earlier = quarters.get(key);
      quarters.set(key, {
        day,
        quarter,
        input: input + (earlier?.input ?? 0),
        cached: cached + (earlier?.cached ?? 0),
        output: output + (earlier?.output ?? 0),
      });
    }
    return [...quarters.values()];
  } finally {
    db.close();
  }
}

/** Recover timestamps for usage already in the daily ledger. Work without a
 * matching record keeps its daily total, including calls outside conversations. */
export function recoverUsageQuarters(
  folder: string,
  ledger: UsageRow[],
): UsageQuarter[] {
  if (!ledger.length || !existsSync(folder)) return [];
  const byAgent = Map.groupBy(ledger, row => row.agentId);
  const saved = new Map<string, UsageQuarter[]>();
  for (const worker of readdirSync(folder, { withFileTypes: true })) {
    // The runtime may suffix Worker with a number when bundling the agent.
    if (!worker.isDirectory() || !/^Worker\d*$/.test(worker.name)) continue;
    const directory = join(folder, worker.name);
    for (const file of readdirSync(directory, { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith('.sqlite')) continue;
      const agent = basename(file.name, '.sqlite');
      if (!byAgent.has(agent)) continue;
      try {
        const quarters = conversationQuarters(join(directory, file.name));
        const own = saved.get(agent) ?? [];
        for (const quarter of quarters) own.push(quarter);
        saved.set(agent, own);
      } catch (error) {
        console.warn(
          'Could not recover token timestamps from an agent log.',
          error,
        );
      }
    }
  }

  const recovered: UsageQuarter[] = [];
  for (const [agent, rows] of byAgent) {
    const ledgerDays = Map.groupBy(rows, row => row.day);
    for (const [day, quarters] of Map.groupBy(
      saved.get(agent) ?? [],
      quarter => quarter.day,
    )) {
      const daily = sumTokenCounts(ledgerDays.get(day) ?? []);
      const found = sumTokenCounts(quarters);
      // A mismatched history can predate daily accounting or include a copy.
      // Only place counts when each category fits this agent's daily total.
      if (
        totalTokens(daily) &&
        found.input <= daily.input &&
        found.cached <= daily.cached &&
        found.output <= daily.output
      ) {
        for (const quarter of quarters) recovered.push(quarter);
      }
    }
  }
  return recovered;
}
