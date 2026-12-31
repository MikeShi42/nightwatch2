import type { Clock } from '@nightwatch/daemon';

/** Time that moves only when a test says so. */
export class FakeClock implements Clock {
  #now: number;
  #next = 1;
  #timers = new Map<number, { at: number; run: () => void }>();

  constructor(start: string | number) {
    this.#now = new Date(start).getTime();
  }

  /** Whole milliseconds, like the real one, however time was moved. */
  now() {
    return Math.floor(this.#now);
  }

  after(ms: number, run: () => void) {
    const id = this.#next++;
    this.#timers.set(id, { at: this.#now + ms, run });
    return () => void this.#timers.delete(id);
  }

  /** Runs every timer due on the way, in order. */
  advance(ms: number) {
    const end = this.#now + ms;
    for (;;) {
      const due = [...this.#timers]
        .filter(([, timer]) => timer.at <= end)
        .sort(([a, x], [b, y]) => x.at - y.at || a - b)[0];
      if (!due) break;
      this.#timers.delete(due[0]);
      this.#now = Math.max(this.#now, due[1].at);
      due[1].run();
    }
    this.#now = end;
  }

  advanceTo(time: string) {
    this.advance(new Date(time).getTime() - this.#now);
  }

  /** The Mac slept: time passed, and no timer ran while it did. */
  sleepUntil(time: string | number) {
    this.#now = new Date(time).getTime();
  }
}
