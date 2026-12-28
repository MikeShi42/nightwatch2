import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { beside } from '../beside.ts';

const LONGEST = 10_000;
const program = beside(
  'data-query.mjs',
  'packages/daemon/src/made/data-query.ts',
);

/** A small database for each agent, for facts it wants to count or compare. */
export class AgentData {
  #folder: string;
  #longest: number;

  constructor(folder: string, longest = LONGEST) {
    this.#folder = folder;
    this.#longest = longest;
  }

  #path = (agentId: string) => join(this.#folder, `${agentId}.sqlite`);

  async query(
    agentId: string,
    sql: string,
    values: (string | number | null)[] = [],
  ): Promise<string> {
    if (!program) throw new Error('A part of Nightwatch is missing.');
    mkdirSync(this.#folder, { recursive: true, mode: 0o700 });
    const printed = await new Promise<string>((resolve, reject) => {
      const child = execFile(
        process.execPath,
        [program],
        {
          // None of the daemon's own surroundings are its business.
          env: { ELECTRON_RUN_AS_NODE: '1', NODE_NO_WARNINGS: '1' },
          timeout: this.#longest,
          killSignal: 'SIGKILL',
          maxBuffer: 4 * 1024 * 1024,
        },
        (error, stdout) => {
          if (!error) resolve(stdout);
          else
            reject(
              new Error(
                error.killed
                  ? 'That took too long or gave too much, so it was stopped. Ask for less.'
                  : 'The database stopped before it finished.',
              ),
            );
        },
      );
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(
        JSON.stringify({ path: this.#path(agentId), sql, values }),
      );
    });
    const answer = JSON.parse(printed) as { said?: string; error?: string };
    if (answer.said === undefined) throw new Error(answer.error);
    return answer.said;
  }

  /** What it has, so the agent doesn't have to remember. */
  async tables(agentId: string): Promise<string> {
    if (!existsSync(this.#path(agentId))) return '';
    const said = await this.query(
      agentId,
      "SELECT sql FROM sqlite_master WHERE type = 'table'",
    );
    return said === 'No rows.' ? '' : said;
  }

  eraseOne(agentId: string) {
    for (const end of ['', '-wal', '-shm', '-journal'])
      rmSync(`${this.#path(agentId)}${end}`, { force: true });
  }

  erase() {
    rmSync(this.#folder, { recursive: true, force: true });
  }
}
