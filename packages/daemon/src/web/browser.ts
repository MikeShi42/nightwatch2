import { spawn, type ChildProcess } from 'node:child_process';
import type { Clock } from '../clock.ts';
import type {
  BrowserReply,
  BrowserRequest,
  Drawing,
  Look,
  SearchResult,
  Web,
  WebPage,
} from './web.ts';

/** Nobody needs a browser standing by. */
const STOP_AFTER = 2 * 60_000;
const ANSWER_LIMIT = 90_000;

type Ask = BrowserRequest extends infer R
  ? R extends { id: number }
    ? Omit<R, 'id'>
    : never
  : never;

export interface BrowserOptions {
  clock: Clock;
  /** Electron, and the script to run in it. */
  program: string;
  script: string;
  /** Its own folder, so it shares nothing with the app's window. */
  folder: string;
  env?: Record<string, string>;
}

/** Starts the hidden browser when an agent needs a page, and ends it after. */
export class HiddenBrowser implements Web {
  #options: BrowserOptions;
  #child: ChildProcess | undefined;
  #waiting = new Map<number, (reply: BrowserReply) => void>();
  #next = 1;
  #cancelStop: (() => void) | undefined;

  constructor(options: BrowserOptions) {
    this.#options = options;
  }

  search = (words: string) =>
    this.#ask({ do: 'search', words }) as Promise<SearchResult[]>;
  open = (url: string) => this.#ask({ do: 'open', url }) as Promise<WebPage>;
  submit = (form: Extract<Ask, { do: 'submit' }>['form']) =>
    this.#ask({ do: 'submit', form }) as Promise<WebPage>;

  draw = (drawing: Drawing) =>
    this.#ask({ do: 'draw', drawing }) as Promise<Look>;

  async #ask(request: Ask): Promise<unknown> {
    this.#cancelStop?.();
    const child = (this.#child ??= this.#start());
    const id = this.#next++;
    const reply = await new Promise<BrowserReply>(resolve => {
      const cancel = this.#options.clock.after(ANSWER_LIMIT, () => {
        // Stuck. A fresh one next time.
        child.kill('SIGKILL');
      });
      this.#waiting.set(id, answer => {
        cancel();
        resolve(answer);
      });
      child.send({ ...request, id });
    });
    if (!this.#waiting.size) this.#stopSoon();
    if ('error' in reply) throw new Error(reply.error);
    return reply.value;
  }

  #start(): ChildProcess {
    const { program, script, folder, env = {} } = this.#options;
    const own = { ...process.env, ...env };
    delete own.ELECTRON_RUN_AS_NODE;
    const child = spawn(program, [script, `--user-data-dir=${folder}`], {
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: own,
    });
    child.on('message', (reply: BrowserReply) => {
      const answer = this.#waiting.get(reply.id);
      this.#waiting.delete(reply.id);
      answer?.(reply);
    });
    const gone = () => {
      if (this.#child !== child) return;
      this.#child = undefined;
      for (const [id, answer] of this.#waiting)
        answer({ id, error: 'The browser stopped before the page was done.' });
      this.#waiting.clear();
    };
    child.on('error', gone);
    child.on('exit', gone);
    return child;
  }

  #stopSoon() {
    this.#cancelStop?.();
    this.#cancelStop = this.#options.clock.after(STOP_AFTER, () => {
      this.close();
    });
  }

  close() {
    this.#cancelStop?.();
    this.#child?.kill();
  }
}
