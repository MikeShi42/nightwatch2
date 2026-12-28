import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { startAtLogin } from './login.ts';

const exec = promisify(execFile);

export interface SleepSpan {
  start: number;
  end: number;
  lidClosed: boolean;
}

/** What Nightwatch needs to know about the Mac. */
export interface System {
  idleSeconds(): Promise<number>;
  pluggedIn(): Promise<boolean>;
  sleepHistory(from: number, to: number): Promise<SleepSpan[]>;
  /** Keeps the Mac from idling to sleep until the returned function is called. */
  keepAwake(): () => void;
  /** Whether macOS starts Nightwatch's background program at login. */
  startAtLogin(on: boolean): void;
}

/** Reads `pmset -g log`. Short maintenance wakes count as sleep. */
export function parseSleepLog(log: string, until: number): SleepSpan[] {
  const spans: SleepSpan[] = [];
  let open: { start: number; lidClosed: boolean } | undefined;
  for (const line of log.split('\n')) {
    const match =
      /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d\d)(\d\d) (\S+)\s+(.*)$/.exec(
        line,
      );
    if (!match) continue;
    const [, day, time, hours, minutes, kind, text = ''] = match;
    const at = Date.parse(`${day}T${time}${hours}:${minutes}`);
    if (kind === 'Sleep' && text.startsWith('Entering')) {
      const lidClosed = text.includes('Clamshell Sleep');
      if (open) open.lidClosed ||= lidClosed;
      else open = { start: at, lidClosed };
    } else if (kind === 'Wake' && open) {
      spans.push({ ...open, end: at });
      open = undefined;
    }
  }
  if (open) spans.push({ ...open, end: until });
  return spans;
}

export const macSystem: System = {
  startAtLogin,
  async idleSeconds() {
    const { stdout } = await exec('ioreg', ['-c', 'IOHIDSystem', '-d', '4']);
    const nanoseconds = /"HIDIdleTime" = (\d+)/.exec(stdout)?.[1];
    return nanoseconds ? Number(nanoseconds) / 1e9 : 0;
  },
  async pluggedIn() {
    const { stdout } = await exec('pmset', ['-g', 'batt']);
    return stdout.includes("'AC Power'");
  },
  async sleepHistory(from, to) {
    const { stdout } = await exec('pmset', ['-g', 'log'], {
      maxBuffer: 256 * 1024 * 1024,
    });
    return parseSleepLog(stdout, to).filter(
      span => span.end > from && span.start < to,
    );
  },
  keepAwake() {
    // -w ends it with this process, so a crash can't keep the Mac awake.
    const child = spawn('caffeinate', ['-i', '-w', String(process.pid)], {
      stdio: 'ignore',
    });
    child.on('error', () => undefined);
    return () => void child.kill();
  },
};
