import type {
  HeldAction,
  HeldStatus,
  MadeKind,
  TokenCount,
} from '@nightwatch/shared';
import { mkdirSync } from 'node:fs';
import type { StoredPage } from './made/pages.ts';
import { dirname } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';

export interface HeldRecord extends HeldAction {
  /** The exact arguments for each item, by key. */
  args: Record<string, Record<string, unknown>>;
  /** What came back, for the agent to read. */
  results?: Record<string, string>;
  /** Whether the agent has heard what the user decided. */
  told: boolean;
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

/** One look a tool or component has had. */
export interface Version {
  id: number;
  agentId: string;
  kind: MadeKind;
  name: string;
  at: number;
  /** Its file and code, as JSON. */
  data: string;
  uses: number;
  /** Why it failed the last time it was used. */
  error: string | null;
  errorAt: number | null;
}

/** One change to how Nightwatch works, kept so it can be undone. */
export interface Edit {
  id: number;
  at: number;
  /** An agent's id, "user", or "outside" for another program. */
  by: string;
  /** What was changed, such as "setting:idleMinutes" or "instructions:inbox". */
  target: string;
  title: string;
  before: unknown;
  after: unknown;
  /** The same two, as the user reads them. */
  was: string;
  now: string;
  undone: boolean;
}

/** Tokens one agent used with one model in one day. */
export interface UsageRow extends TokenCount {
  day: string;
  /** Empty when it can't be told whose they were. */
  agentId: string;
  /** Its name at the time, for after it's gone. */
  agent: string;
  provider: string;
  model: string;
}

export interface UsageQuarter extends TokenCount {
  day: string;
  quarter: number;
}

const usageQuartersBackfilled = 'usageQuartersBackfilled';

/** Everything that changes while agents work. */
export class Store {
  #db: DatabaseSync;
  #writeQuarter: StatementSync;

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
      CREATE INDEX IF NOT EXISTS runs_night ON runs (night);
      CREATE TABLE IF NOT EXISTS facts (
        key TEXT PRIMARY KEY, value TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS edits (
        id INTEGER PRIMARY KEY, data TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS versions (
        id INTEGER PRIMARY KEY, agent_id TEXT NOT NULL, kind TEXT NOT NULL,
        name TEXT NOT NULL, at INTEGER NOT NULL, data TEXT NOT NULL,
        uses INTEGER NOT NULL DEFAULT 0, error TEXT, error_at INTEGER
      ) STRICT;
      CREATE TABLE IF NOT EXISTS usage (
        day TEXT NOT NULL, agent_id TEXT NOT NULL, agent TEXT NOT NULL,
        provider TEXT NOT NULL, model TEXT NOT NULL,
        input INTEGER NOT NULL, cached INTEGER NOT NULL,
        output INTEGER NOT NULL,
        PRIMARY KEY (day, agent_id, provider, model)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS usage_quarters (
        day TEXT NOT NULL, quarter INTEGER NOT NULL CHECK (quarter BETWEEN 0 AND 95),
        input INTEGER NOT NULL, cached INTEGER NOT NULL, output INTEGER NOT NULL,
        PRIMARY KEY (day, quarter)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS pages (
        id TEXT PRIMARY KEY, agent_id TEXT NOT NULL,
        created_at INTEGER NOT NULL, data TEXT NOT NULL
      ) STRICT;
    `);
    this.#writeQuarter = this.#db.prepare(
      `INSERT INTO usage_quarters (day, quarter, input, cached, output)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET input = input + excluded.input,
         cached = cached + excluded.cached, output = output + excluded.output`,
    );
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

  runs = (limit = 50, night?: string): RunRecord[] =>
    this.#db
      .prepare(
        `SELECT * FROM runs ${night === undefined ? '' : 'WHERE night = ?'}
         ORDER BY started_at DESC, rowid DESC LIMIT ?`,
      )
      .all(...(night === undefined ? [limit] : [night, limit]))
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

  addEdit(edit: Omit<Edit, 'id'>): number {
    return Number(
      this.#db
        .prepare('INSERT INTO edits (data) VALUES (?)')
        .run(JSON.stringify(edit)).lastInsertRowid,
    );
  }

  saveEdit({ id, ...edit }: Edit) {
    this.#db
      .prepare('UPDATE edits SET data = ? WHERE id = ?')
      .run(JSON.stringify(edit), id);
  }

  #edit = (row: Record<string, unknown>) => ({
    ...(JSON.parse(String(row.data)) as Omit<Edit, 'id'>),
    id: Number(row.id),
  });

  edit(id: number): Edit | undefined {
    const row = this.#db.prepare('SELECT * FROM edits WHERE id = ?').get(id);
    return row && this.#edit(row);
  }

  /** Newest first. */
  edits = (limit = 200): Edit[] =>
    this.#db
      .prepare('SELECT * FROM edits ORDER BY id DESC LIMIT ?')
      .all(limit)
      .map(this.#edit);

  addVersion(version: {
    agentId: string;
    kind: MadeKind;
    name: string;
    at: number;
    data: string;
  }) {
    const { agentId, kind, name, at, data } = version;
    this.#db
      .prepare(
        'INSERT INTO versions (agent_id, kind, name, at, data) VALUES (?, ?, ?, ?, ?)',
      )
      .run(agentId, kind, name, at, data);
  }

  #version = (row: Record<string, unknown>): Version => ({
    id: Number(row.id),
    agentId: String(row.agent_id),
    kind: row.kind as MadeKind,
    name: String(row.name),
    at: Number(row.at),
    data: String(row.data),
    uses: Number(row.uses),
    error: typeof row.error === 'string' ? row.error : null,
    errorAt: row.error_at === null ? null : Number(row.error_at),
  });

  /** Newest first. */
  versions = (agentId: string, kind: MadeKind, name: string): Version[] =>
    this.#db
      .prepare(
        'SELECT * FROM versions WHERE agent_id = ? AND kind = ? AND name = ? ORDER BY id DESC',
      )
      .all(agentId, kind, name)
      .map(this.#version);

  version(id: number): Version | undefined {
    const row = this.#db.prepare('SELECT * FROM versions WHERE id = ?').get(id);
    return row && this.#version(row);
  }

  /** Counts a use. Working again clears the last error. */
  useVersion(id: number, at: number, error: string | null) {
    this.#db
      .prepare(
        'UPDATE versions SET uses = uses + 1, error = ?, error_at = ? WHERE id = ?',
      )
      .run(error, error === null ? null : at, id);
  }

  /** It was drawn, and that failed. Being drawn again isn't another use. */
  versionFailed(id: number, at: number, error: string) {
    this.#db
      .prepare('UPDATE versions SET error = ?, error_at = ? WHERE id = ?')
      .run(error, at, id);
  }

  addUsage(use: UsageRow, quarter?: number) {
    const daily = this.#db.prepare(
      `INSERT INTO usage
       (day, agent_id, agent, provider, model, input, cached, output)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET agent = excluded.agent,
         input = input + excluded.input, cached = cached + excluded.cached,
         output = output + excluded.output`,
    );
    const counts = [use.input, use.cached, use.output];
    const saveDay = () =>
      daily.run(
        use.day,
        use.agentId,
        use.agent,
        use.provider,
        use.model,
        ...counts,
      );
    if (quarter === undefined) {
      saveDay();
      return;
    }
    this.#usageTransaction(() => {
      saveDay();
      this.#writeQuarter.run(use.day, quarter, ...counts);
    });
  }

  #usageTransaction(save: () => void) {
    this.#db.exec('BEGIN');
    try {
      save();
      this.#db.exec('COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Save recovered usage once, before new model calls start recording quarters. */
  startUsageQuarters(
    start: Pick<UsageQuarter, 'day' | 'quarter'>,
    recover: () => UsageQuarter[],
  ): Pick<UsageQuarter, 'day' | 'quarter'> {
    const saved = this.get<typeof start | null>(usageQuartersBackfilled, null);
    if (saved) return saved;
    const recovered = recover();
    this.#usageTransaction(() => {
      for (const { day, quarter, input, cached, output } of recovered)
        this.#writeQuarter.run(day, quarter, input, cached, output);
      this.set(usageQuartersBackfilled, start);
    });
    return start;
  }

  usageQuarters = (from: string, through: string): UsageQuarter[] =>
    this.#db
      .prepare(
        'SELECT * FROM usage_quarters WHERE day BETWEEN ? AND ? ORDER BY day, quarter',
      )
      .all(from, through)
      .map(row => ({
        day: String(row.day),
        quarter: Number(row.quarter),
        input: Number(row.input),
        cached: Number(row.cached),
        output: Number(row.output),
      }));

  /** From this day on. Days sort as text. */
  usage = (day: string): UsageRow[] =>
    this.#db
      .prepare('SELECT * FROM usage WHERE day >= ? ORDER BY day')
      .all(day)
      .map(row => ({
        day: String(row.day),
        agentId: String(row.agent_id),
        agent: String(row.agent),
        provider: String(row.provider),
        model: String(row.model),
        input: Number(row.input),
        cached: Number(row.cached),
        output: Number(row.output),
      }));

  savePage(page: StoredPage) {
    this.#db
      .prepare(
        'INSERT OR REPLACE INTO pages (id, agent_id, created_at, data) VALUES (?, ?, ?, ?)',
      )
      .run(page.id, page.agentId, page.createdAt, JSON.stringify(page));
  }

  page(id: string): StoredPage | undefined {
    const row = this.#db.prepare('SELECT data FROM pages WHERE id = ?').get(id);
    return row && (JSON.parse(String(row.data)) as StoredPage);
  }

  /** The page itself, or what it was last corrected to. */
  latestPage(id: string): StoredPage | undefined {
    const page = this.page(id);
    return page?.replacedBy ? this.latestPage(page.replacedBy) : page;
  }

  heldWithPage = (pageId: string) =>
    this.#heldRows("json_extract(data, '$.pageId') = ?", pageId);

  /** Everything that led to a corrected page now leads to the new one. */
  replacePage(old: StoredPage, page: StoredPage) {
    this.savePage({ ...old, replacedBy: page.id });
    for (const held of this.heldWithPage(old.id))
      this.saveHeld({ ...held, pageId: page.id });
  }

  /** Everything about one agent, but not the tokens it used. */
  forgetAgent(agentId: string) {
    for (const table of ['held', 'runs', 'versions', 'pages'])
      this.#db.prepare(`DELETE FROM ${table} WHERE agent_id = ?`).run(agentId);
    this.#db
      .prepare(
        "DELETE FROM edits WHERE json_extract(data, '$.target') LIKE '%:' || ?",
      )
      .run(agentId);
    this.#db
      .prepare('DELETE FROM facts WHERE key = ?')
      .run(`firstInstructions:${agentId}`);
  }

  /** Tokens stay counted. They were used, whatever happens to the agents. */
  clear() {
    this.#db.exec(
      `DELETE FROM held; DELETE FROM runs; DELETE FROM facts WHERE key != '${usageQuartersBackfilled}';
       DELETE FROM edits; DELETE FROM versions; DELETE FROM pages;`,
    );
  }

  close() {
    this.#db.close();
  }
}
