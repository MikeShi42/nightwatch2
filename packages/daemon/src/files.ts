import {
  AgentFileSchema,
  PermissionsSchema,
  ScheduleSchema,
  SettingsSchema,
  type AgentFile,
  type Permissions,
  type Problem,
  type Schedule,
  type Settings,
  type Time,
} from '@nightwatch/shared';
import {
  mkdirSync,
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import * as v from 'valibot';

export interface NewAgent {
  id: string;
  file: v.InferInput<typeof AgentFileSchema>;
  instructions: string;
  permissions: Permissions;
  schedule: v.InferInput<typeof ScheduleSchema>;
}

const read = (path: string) => {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
};

/**
 * Everything the user can configure, as files they can edit. Files are read
 * when they are needed, so a saved edit applies at once. A file that can't be
 * read keeps its last good version and is reported as a problem.
 */
export class Files {
  readonly home: string;
  #good = new Map<string, unknown>();
  #problems = new Map<string, Problem>();

  constructor(home: string) {
    this.home = home;
    mkdirSync(join(home, 'agents'), { recursive: true, mode: 0o700 });
  }

  problems = (): Problem[] => [...this.#problems.values()];

  reportProblem(problem: Problem) {
    this.#problems.set(problem.id, problem);
  }

  clearProblem(id: string) {
    this.#problems.delete(id);
  }

  #json<T extends v.GenericSchema>(
    path: string,
    schema: T,
    missing: v.InferOutput<T>,
  ): v.InferOutput<T> {
    const full = join(this.home, path);
    const text = read(full);
    if (text === undefined) {
      this.#problems.delete(path);
      return missing;
    }
    try {
      const value = v.parse(schema, JSON.parse(text));
      this.#good.set(path, value);
      this.#problems.delete(path);
      return value;
    } catch (error) {
      this.#problems.set(path, {
        id: path,
        title: `Can’t read ${path}`,
        detail: `${error instanceof Error ? error.message : String(error)} The last version that worked is still in use.`,
      });
      // With no earlier version, the safe reading of a broken file is "nothing".
      return this.#good.get(path) ?? missing;
    }
  }

  #write(path: string, text: string) {
    const full = join(this.home, path);
    mkdirSync(dirname(full), { recursive: true, mode: 0o700 });
    writeFileSync(`${full}.tmp`, text, { mode: 0o600 });
    renameSync(`${full}.tmp`, full);
  }

  #writeJson = (path: string, value: unknown) =>
    this.#write(path, `${JSON.stringify(value, null, 2)}\n`);

  settings = (): Settings =>
    this.#json('settings.json', SettingsSchema, v.parse(SettingsSchema, {}));

  updateSettings(change: (settings: Settings) => Settings) {
    this.#writeJson('settings.json', change(this.settings()));
  }

  agentIds = (): string[] =>
    readdirSync(join(this.home, 'agents'), { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .filter(id => read(join(this.home, 'agents', id, 'agent.json')))
      .sort((a, b) =>
        a === 'main' ? -1 : b === 'main' ? 1 : a.localeCompare(b),
      );

  agent = (id: string): AgentFile =>
    this.#json(`agents/${id}/agent.json`, AgentFileSchema, {
      name: id,
      icon: 'star',
      until: null,
    });

  permissions = (id: string): Permissions =>
    this.#json(`agents/${id}/permissions.json`, PermissionsSchema, {});

  schedule = (id: string): Schedule =>
    this.#json(`agents/${id}/schedule.json`, ScheduleSchema, {
      runs: [],
      whenBusy: 'wait',
      paused: false,
    });

  instructions = (id: string) =>
    read(join(this.home, 'agents', id, 'instructions.md'))?.trim() ?? '';

  memory = (id: string) =>
    read(join(this.home, 'agents', id, 'memory.md'))?.trim() ?? '';

  setInstructions(id: string, text: string) {
    this.#write(`agents/${id}/instructions.md`, `${text.trim()}\n`);
  }

  remember(id: string, note: string) {
    const before = this.memory(id);
    const line = `- ${note.replaceAll(/\s+/g, ' ').trim()}`;
    this.#write(
      `agents/${id}/memory.md`,
      `${before ? `${before}\n` : ''}${line}\n`,
    );
  }

  createAgent({ id, file, instructions, permissions, schedule }: NewAgent) {
    this.setInstructions(id, instructions);
    this.#writeJson(`agents/${id}/permissions.json`, permissions);
    this.#writeJson(`agents/${id}/schedule.json`, schedule);
    this.#writeJson(`agents/${id}/agent.json`, file);
  }

  updateAgent(id: string, change: Partial<AgentFile>) {
    this.#writeJson(`agents/${id}/agent.json`, {
      ...this.agent(id),
      ...change,
    });
  }

  setSchedule(id: string, change: Partial<Schedule>) {
    this.#writeJson(`agents/${id}/schedule.json`, {
      ...this.schedule(id),
      ...change,
    });
  }

  addTime(id: string, time: Time) {
    const { runs } = this.schedule(id);
    this.setSchedule(id, { runs: [...runs, time] });
  }

  removeTime(id: string, timeId: string) {
    const { runs } = this.schedule(id);
    this.setSchedule(id, { runs: runs.filter(run => run.id !== timeId) });
  }

  setPermissions(id: string, permissions: Permissions) {
    this.#writeJson(`agents/${id}/permissions.json`, permissions);
  }

  setMemory(id: string, text: string) {
    this.#write(
      `agents/${id}/memory.md`,
      text.trim() ? `${text.trim()}\n` : '',
    );
  }

  /** An id nobody has had, so a new agent can't inherit an old conversation. */
  freeId(name: string): string {
    const base =
      name
        .toLowerCase()
        .normalize('NFKD')
        .replaceAll(/[^a-z0-9]+/g, '-')
        .slice(0, 40)
        .replaceAll(/^-+|-+$/g, '') || 'agent';
    const taken = (id: string) =>
      ['agents', 'removed'].some(folder =>
        existsSync(join(this.home, folder, id)),
      );
    let id = base;
    for (let n = 2; taken(id); n += 1) id = `${base}-${n}`;
    return id;
  }

  /** Moves an agent's files aside. The user can still find them. */
  removeAgent(id: string) {
    mkdirSync(join(this.home, 'removed'), { recursive: true, mode: 0o700 });
    renameSync(join(this.home, 'agents', id), join(this.home, 'removed', id));
    for (const path of [...this.#good.keys(), ...this.#problems.keys()])
      if (path.startsWith(`agents/${id}/`)) {
        this.#good.delete(path);
        this.#problems.delete(path);
      }
  }

  removeAgents() {
    rmSync(join(this.home, 'agents'), { recursive: true, force: true });
    mkdirSync(join(this.home, 'agents'), { recursive: true, mode: 0o700 });
    this.#good.clear();
    this.#problems.clear();
  }
}
