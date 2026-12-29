interface AuroraEnvironment {
  visibility: EventTarget;
  motion: EventTarget;
  hidden: () => boolean;
  reduced: () => boolean;
  every: (frame: () => void, ms: number) => number;
  cancel: (timer: number) => void;
}

export function watchAurora(
  draw: (phase: number) => void,
  env: AuroraEnvironment,
) {
  let timer: number | undefined;
  let phase = 0;
  const stop = () => {
    if (timer !== undefined) env.cancel(timer);
    timer = undefined;
  };
  const sync = () => {
    stop();
    if (env.hidden()) return;
    draw(phase);
    if (!env.reduced()) {
      timer = env.every(() => {
        phase += 0.09;
        draw(phase);
      }, 110);
    }
  };
  env.visibility.addEventListener('visibilitychange', sync);
  env.motion.addEventListener('change', sync);
  sync();
  return () => {
    stop();
    env.visibility.removeEventListener('visibilitychange', sync);
    env.motion.removeEventListener('change', sync);
  };
}

const colors = [
  '#03050d',
  '#0d163a',
  '#182c68',
  '#165c8e',
  '#26a8c8',
  '#96f0fa',
];
const noisePool = Array.from({ length: 400 }, (_, i) => {
  const number = Math.sin(i * 127.1) * 43758.5453;
  return number - Math.floor(number);
});
const smooth = (v: number) => v * v * (3 - 2 * v);
const ramp = (start: number, end: number, sample: number) =>
  smooth(Math.max(0, Math.min(1, (sample - start) / (end - start))));
function noise(at: number) {
  const index = Math.floor(at);
  const left = ((index % 400) + 400) % 400;
  const a = noisePool[left] ?? 0;
  const b = noisePool[(left + 1) % 400] ?? 0;
  return a + (b - a) * smooth(at - index);
}

// Ordered dither gives the curtains a fixed grid even as their brightness changes.
function threshold(column: number, row: number) {
  let rank = 0;
  for (let bit = 0; bit < 3; bit++) {
    const x = (column >> bit) & 1;
    const y = (row >> bit) & 1;
    rank = rank * 4 + 2 * (x ^ y) + y;
  }
  return (rank + 0.5) / 64;
}

function curtain(x: number, phase: number, height: number, lower: boolean) {
  const seed = lower ? 0 : 40;
  const edge =
    (lower ? height - 92 : 112) +
    Math.sin(x * (lower ? 0.011 : 0.017) + seed + phase * 0.13) *
      (lower ? 46.2 : 18.7) +
    x * (lower ? -0.34 : 0.12) +
    34 * noise(x * 0.03 + seed + phase * 0.1);
  const brightness =
    (lower ? 1.05 : 0.5) *
    (0.35 +
      0.65 * noise(x * 0.075 + seed * 3 + phase * 0.16) ** 1.6 +
      0.18 * noise(x * 0.31 + seed));
  const length =
    (lower ? 280 : 120) *
    (0.45 + 0.75 * noise(x * 0.045 + seed * 7 - phase * 0.12));
  return (y: number) => {
    const depth = edge - y;
    return (
      brightness *
      0.95 *
      Math.exp(depth > 0 ? -depth / (length * 0.42) : depth / 9)
    );
  };
}

export function paintAurora(context: CanvasRenderingContext2D, phase: number) {
  const { width, height } = context.canvas;
  context.fillStyle = colors[0] ?? '#03050d';
  context.fillRect(0, 0, width, height);
  for (let x = 0; x < width; x += 3) {
    const top = curtain(x, phase, height, false);
    const bottom = curtain(x, phase, height, true);
    const column = x / 3;
    for (let y = 0; y < height; y += 3) {
      const row = y / 3;
      const quiet =
        1 - 0.92 * ramp(50, 130, y) * (1 - ramp(height - 300, height - 160, y));
      const fade = 1 - 0.72 * ramp(height - 115, height - 60, y);
      const power =
        5 * (Math.min(1, 0.03 + top(y) + bottom(y)) * quiet * fade + 0.028);
      const rank = Math.min(5, Math.floor(power + 1 - threshold(column, row)));
      const sparkle =
        (noisePool[(column * 37 + row * 91) % 400] ?? 0) *
        (noisePool[(column * 53 + row * 17) % 397] ?? 0);
      if (sparkle > 0.965 && rank < 3) {
        context.fillStyle = y > 84 && y < height - 240 ? '#263258' : '#96acd7';
      } else {
        if (rank === 0) continue;
        context.fillStyle = colors[rank] ?? '#03050d';
      }
      context.fillRect(x, y, 2, 2);
    }
  }
}
