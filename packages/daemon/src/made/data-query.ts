/**
 * Runs one statement on an agent's database, then ends. It has a process of
 * its own because SQLite can't be interrupted: a statement that never finishes
 * would otherwise stop every agent and the app with it.
 */
import { text } from 'node:stream/consumers';
import { constants, DatabaseSync } from 'node:sqlite';

const MOST_ROWS = 200;
/** What could reach another file, or change how SQLite works. */
const refused = new Set([
  constants.SQLITE_ATTACH,
  constants.SQLITE_DETACH,
  constants.SQLITE_PRAGMA,
]);

function query(path: string, sql: string, values: (string | number | null)[]) {
  const db = new DatabaseSync(path);
  // About 100 MB.
  db.exec('PRAGMA max_page_count = 25000; PRAGMA busy_timeout = 5000');
  db.setAuthorizer(code =>
    refused.has(code) ? constants.SQLITE_DENY : constants.SQLITE_OK,
  );
  const statement = db.prepare(sql);
  if (!statement.columns().length) {
    const { changes } = statement.run(...values);
    return `Done. ${changes} rows changed.`;
  }
  const rows: string[] = [];
  for (const row of statement.iterate(...values)) {
    if (rows.length === MOST_ROWS) {
      rows.push(`Only the first ${MOST_ROWS} rows are shown.`);
      break;
    }
    rows.push(JSON.stringify(row));
  }
  return rows.join('\n') || 'No rows.';
}

const { path, sql, values } = JSON.parse(await text(process.stdin)) as {
  path: string;
  sql: string;
  values: (string | number | null)[];
};
let answer: { said: string } | { error: string };
try {
  answer = { said: query(path, sql, values) };
} catch (error) {
  answer = { error: (error as Error).message };
}
process.stdout.write(JSON.stringify(answer));
