import type { HeldAction, HeldStatus } from '@nightwatch/shared';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface HeldRecord extends HeldAction {
  /** The exact arguments for each item, by key. */
  args: Record<string, Record<string, unknown>>;
  /** What came back, for the agent to read. */
  results?: Record<string, string>;
  /** Whether the agent has heard what the user decided. */
  told: boolean;
  /** Which button the user pressed, when there were two. */
  pressed?: string;
}

export interface RunRecord {
  id: string;
  agentId: string;
  cause: 'user' | 'night' | 'time';
  /** The night it belongs to, such as 2026-12-29, or the time that came round. */
  night: string | null;
  startedAt: number;
  endedAt: number | null;
  tokens: number;
  /** Emails it read. */
  read: number;
  error: string | null;
}

/** Everything that changes while agents work. */
export class Store {
  #db: DatabaseSync;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.#db = new DatabaseSync(path);
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS held (
        id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, status TEXT NOT NULL,
        created_at INTEGER NOT NULL, told INTEGER NOT NULL, data TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS held_status ON held (status);
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, cause TEXT NOT NULL,
        night TEXT, started_at INTEGER NOT NULL, ended_at INTEGER,
        tokens INTEGER NOT NULL, read INTEGER NOT NULL, error TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS facts (
        key TEXT PRIMARY KEY, value TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS changes (
        id INTEGER PRIMARY KEY, at INTEGER NOT NULL, agent_id TEXT,
        what TEXT NOT NULL, before TEXT NOT NULL, after TEXT NOT NULL
      ) STRICT;
    `);
  }

  get<T>(key: string, missing: T): T {
    const row = this.#db
      .prepare('SELECT value FROM facts WHERE key = ?')
      .get(key);
    return row ? (JSON.parse(String(row.value)) as T) : missing;
  }

  set(key: string, value: unknown) {
    this.#db
      .prepare('INSERT OR REPLACE INTO facts (key, value) VALUES (?, ?)')
      .run(key, JSON.stringify(value));
  }

  saveHeld(held: HeldRecord) {
    this.#db
      .prepare(
        `INSERT OR REPLACE INTO held (id, agent_id, status, created_at, told, data)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        held.id,
        held.agentId,
        held.status,
        held.createdAt,
        held.told ? 1 : 0,
        JSON.stringify(held),
      );
  }

  held(id: string): HeldRecord | undefined {
    const row = this.#db.prepare('SELECT data FROM held WHERE id = ?').get(id);
    return row && (JSON.parse(String(row.data)) as HeldRecord);
  }

  #heldRows = (where: string, ...values: (string | number)[]) =>
    this.#db
      .prepare(
        `SELECT data FROM held WHERE ${where} ORDER BY created_at, rowid`,
      )
      .all(...values)
      .map(row => JSON.parse(String(row.data)) as HeldRecord);

  heldWithStatus = (status: HeldStatus) => this.#heldRows('status = ?', status);

  /** The newest thing an agent filed on a topic. */
  lastOn = (agentId: string, topic: string): HeldRecord | undefined =>
    this.#heldRows(
      "agent_id = ? AND json_extract(data, '$.action') = 'filed' AND json_extract(data, '$.topic') = ?",
      agentId,
      topic,
    ).at(-1);

  heldFrom = (agentId: string, since: number) =>
    this.#heldRows('agent_id = ? AND created_at >= ?', agentId, since);

  letGoSince = (time: number) =>
    this.#heldRows(
      "status = 'expired' AND json_extract(data, '$.decidedAt') >= ?",
      time,
    );

  heldSince = (time: number) =>
    this.#heldRows("status = 'pending' OR created_at >= ?", time);

  /** Decisions the agent has not heard about yet. */
  untold = () =>
    this.#heldRows(
      "told = 0 AND status IN ('done', 'declined', 'failed', 'uncertain')",
    );

  saveRun(run: RunRecord) {
    this.#db
      .prepare(
        `INSERT OR REPLACE INTO runs
         (id, agent_id, cause, night, started_at, ended_at, tokens, read, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        run.id,
        run.agentId,
        run.cause,
        run.night,
        run.startedAt,
        run.endedAt,
        run.tokens,
        run.read,
        run.error,
      );
  }

  runs = (limit = 50): RunRecord[] =>
    this.#db
      .prepare(
        'SELECT * FROM runs ORDER BY started_at DESC, rowid DESC LIMIT ?',
      )
      .all(limit)
      .map(row => ({
        id: String(row.id),
        agentId: String(row.agent_id),
        cause: row.cause as RunRecord['cause'],
        night: row.night === null ? null : String(row.night),
        startedAt: Number(row.started_at),
        endedAt: row.ended_at === null ? null : Number(row.ended_at),
        tokens: Number(row.tokens),
        read: Number(row.read),
        error: row.error === null ? null : String(row.error),
      }));

  recordChange(change: {
    at: number;
    agentId: string;
    what: string;
    before: string;
    after: string;
  }) {
    this.#db
      .prepare(
        'INSERT INTO changes (at, agent_id, what, before, after) VALUES (?, ?, ?, ?, ?)',
      )
      .run(change.at, change.agentId, change.what, change.before, change.after);
  }

  clear() {
    this.#db.exec(
      'DELETE FROM held; DELETE FROM runs; DELETE FROM facts; DELETE FROM changes;',
    );
  }

  close() {
    this.#db.close();
  }
}
