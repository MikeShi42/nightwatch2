import type { SleepSpan, System } from '@nightwatch/daemon';

export class FakeSystem implements System {
  idle = 0;
  plugged = true;
  sleeps: SleepSpan[] = [];
  /** How many holds are keeping the Mac awake. */
  awake = 0;
  atLogin = false;

  startAtLogin(on: boolean) {
    this.atLogin = on;
  }
  idleSeconds() {
    return Promise.resolve(this.idle);
  }
  pluggedIn() {
    return Promise.resolve(this.plugged);
  }
  sleepHistory(from: number, to: number) {
    return Promise.resolve(
      this.sleeps.filter(span => span.end > from && span.start < to),
    );
  }
  keepAwake() {
    this.awake += 1;
    return () => void (this.awake -= 1);
  }
}
