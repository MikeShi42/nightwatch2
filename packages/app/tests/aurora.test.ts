import { expect, test } from 'vitest';
import { watchAurora } from '../src/renderer/aurora.ts';

test('the aurora cancels its timer while hidden and when leaving the sky', () => {
  const visibility = new EventTarget();
  const motion = new EventTarget();
  let hidden = false;
  let reduced = false;
  const frames: number[] = [];
  let tick: (() => void) | undefined;
  const stop = watchAurora(frame => frames.push(frame), {
    visibility,
    motion,
    hidden: () => hidden,
    reduced: () => reduced,
    every(frame, ms) {
      expect(ms).toBe(110);
      tick = frame;
      return 1;
    },
    cancel() {
      tick = undefined;
    },
  });
  expect(frames).toHaveLength(1);
  tick?.();
  expect(frames).toHaveLength(2);
  hidden = true;
  visibility.dispatchEvent(new Event('visibilitychange'));
  expect(tick).toBeUndefined();
  tick?.();
  expect(frames).toHaveLength(2);
  hidden = false;
  reduced = true;
  visibility.dispatchEvent(new Event('visibilitychange'));
  expect(frames).toHaveLength(3);
  expect(tick).toBeUndefined();
  reduced = false;
  motion.dispatchEvent(new Event('change'));
  expect(tick).toBeDefined();
  stop();
  expect(tick).toBeUndefined();
});
