import type { LocalHardware } from '@nightwatch/shared';
import { arch, cpus, platform, totalmem } from 'node:os';

// Peak bandwidth from Apple chip announcements and Mac technical specifications.
// M1 is approximate. Other pairs cover variants with the same chip name.
const peakBandwidth: Record<string, number | [number, number]> = {
  M1: [60, 70],
  'M1 Pro': 200,
  'M1 Max': 400,
  'M1 Ultra': 800,
  M2: 100,
  'M2 Pro': 200,
  'M2 Max': 400,
  'M2 Ultra': 800,
  M3: 100,
  'M3 Pro': 150,
  'M3 Max': [300, 400],
  'M3 Ultra': 819,
  M4: 120,
  'M4 Pro': 273,
  'M4 Max': [410, 546],
  M5: [153, 170],
  'M5 Pro': 307,
  'M5 Max': [460, 614],
};

export function readLocalHardware(): LocalHardware {
  // Node reads the chip name and physical memory locally on macOS.
  const cores = cpus();
  const chip = cores[0]?.model.trim() || null;
  const memoryBytes = totalmem();
  const appleSilicon = /^Apple (M\d+(?: Pro| Max| Ultra)?)$/i.exec(chip ?? '');
  const model = appleSilicon?.[1];
  let peak = model ? peakBandwidth[model] : undefined;
  if (model === 'M3 Max' && cores.length === 14) peak = 300;
  if (model === 'M3 Max' && cores.length === 16) peak = 400;
  if (model === 'M4 Max' && cores.length === 14) peak = 410;
  if (model === 'M4 Max' && cores.length === 16) peak = 546;
  if (model === 'M5' && memoryBytes === 16 * 2 ** 30) peak = 153;

  const [low, high] = Array.isArray(peak) ? peak : [peak, peak];
  return {
    chip,
    memoryBytes,
    unifiedMemory: platform() === 'darwin' && (!!model || arch() === 'arm64'),
    bandwidth: low && high ? { low, high } : null,
  };
}
