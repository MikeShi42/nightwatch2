import type { LocalHardware } from '@nightwatch/shared';

export const gib = 2 ** 30;

// https://ollama.com/library/qwen3.5:4b-q4_K_M
export const smallestOvernightModel = {
  id: '4b',
  name: 'Qwen3.5 4B',
  gb: 3.3,
  active: 1,
} as const;

export const qwen4Reference = {
  id: 'qwen4-35b',
  name: 'Qwen4 35B',
  // Published 4-bit builds can leave the n-gram table on disk on a 32 GB Mac.
  // https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF/blob/refs%2Fpr%2F1/README.md
  minimumMemory: 32,
} as const;

/** Reference 4-bit builds. Qwen3.5 weight sizes are in decimal GB. */
export const overnightModels = [
  qwen4Reference,
  // https://huggingface.co/unsloth/Qwen3.5-397B-A17B-GGUF/tree/main/Q4_K_M
  { id: '397b', name: 'Qwen3.5 397B-A17B', gb: 244, active: 17 / 397 },
  // https://huggingface.co/unsloth/Qwen3.5-122B-A10B-GGUF/tree/main/Q4_K_M
  { id: '122b', name: 'Qwen3.5 122B-A10B', gb: 76.5, active: 10 / 122 },
  // https://huggingface.co/unsloth/Qwen3.5-35B-A3B-GGUF/tree/main
  { id: '35b', name: 'Qwen3.5 35B-A3B', gb: 22, active: 3 / 35 },
  // https://huggingface.co/unsloth/Qwen3.5-27B-GGUF
  { id: '27b', name: 'Qwen3.5 27B', gb: 16.7, active: 1 },
  // Same Q4_K_M build that Nightwatch offers as a download.
  { id: '9b', name: 'Qwen3.5 9B', gb: 5.680522464, active: 1 },
  smallestOvernightModel,
] as const;

export type OvernightModel = (typeof overnightModels)[number];

export function memoryNeeded(model: OvernightModel) {
  if (model.id === qwen4Reference.id) return model.minimumMemory;
  const weights = (model.gb * 1e9) / gib;
  return Math.max(weights + 4, weights / 0.8);
}

// Published oMLX Qwen4 35B oQ4e-mtp generation rates at 1K and 4K context.
const qwen4Benchmarks = [
  {
    chip: 'Apple M3 Pro',
    memoryBytes: 36 * gib,
    low: 32.4,
    high: 34,
    url: 'https://omlx.ai/benchmarks/performance/zv6xm2nw',
  },
  {
    chip: 'Apple M4 Pro',
    memoryBytes: 48 * gib,
    low: 48.9,
    high: 55.2,
    url: 'https://omlx.ai/benchmarks/performance/9ek33je1',
  },
] as const;

export type OvernightRate = { low: number; high: number } & (
  | { kind: 'benchmark' | 'extrapolated'; source: string }
  | { kind: 'bandwidth' | 'measured' }
);

export function overnightRate(
  model: OvernightModel,
  hardware: LocalHardware | undefined,
): OvernightRate | null {
  const bandwidth = hardware?.bandwidth;
  if (!hardware?.unifiedMemory || !bandwidth) return null;

  if (model.id === qwen4Reference.id) {
    const benchmark = qwen4Benchmarks.find(
      sample =>
        sample.chip === hardware.chip &&
        sample.memoryBytes === hardware.memoryBytes,
    );
    if (benchmark)
      return {
        kind: 'benchmark',
        low: benchmark.low,
        high: benchmark.high,
        source: benchmark.url,
      };
    const baseline = qwen4Benchmarks[0];
    // Approximate other chips with bandwidth scaling and a wider range.
    return {
      kind: 'extrapolated',
      low: (baseline.low * bandwidth.low * 0.8) / 150,
      high: (baseline.high * bandwidth.high * 1.2) / 150,
      source: baseline.url,
    };
  }

  // Single-stream decoding is often bandwidth limited. Use the active share
  // of the weights for MoE and a broad allowance for overhead. This is a
  // planning heuristic, with no measured per-model calibration.
  const activeGB = model.gb * model.active;
  return {
    kind: 'bandwidth',
    low: (bandwidth.low * 0.3) / activeGB,
    high: (bandwidth.high * 0.55) / activeGB,
  };
}

// Both references share standard rates for prompts up to 272K tokens. Cache
// writes use Sonnet's 5-minute and Sol's 30-minute rates.
export const qwen4ApiComparison = {
  outputUsdPerMillion: 10,
  openai: {
    name: 'GPT-6.2 Sol',
    pricing:
      'https://developers.openai.com/api/docs/models/gpt-6.2-sol#pricing',
  },
  claude: {
    name: 'Claude Sonnet 5.6',
    pricing:
      'https://platform.claude.com/docs/en/models/sonnet-5-6/overview#pricing',
  },
};

export const apiInputRates = [
  { id: 'uncached', label: 'Uncached input', usdPerMillion: 2 },
  { id: 'cacheReads', label: 'Cache reads', usdPerMillion: 0.1 },
  { id: 'cacheWrites', label: 'Cache writes', usdPerMillion: 2.5 },
] as const;

export type ApiInputMix = Record<(typeof apiInputRates)[number]['id'], string>;

/** Example tokens in each input category per generated output token. */
export const exampleApiInputMix: ApiInputMix = {
  uncached: '1.2',
  cacheReads: '1.5',
  cacheWrites: '0.3',
};

export function validApiInputRatio(value: string) {
  const ratio = Number(value);
  return value.trim() !== '' && Number.isFinite(ratio) && ratio >= 0;
}

export function estimateApiWorkload(output: number, mix: ApiInputMix) {
  if (apiInputRates.some(({ id }) => !validApiInputRatio(mix[id]))) return null;

  // Input categories are mutually exclusive. Cache writes are priced once,
  // at the write rate.
  const categories = [
    {
      label: 'Output',
      tokens: Math.round(output),
      usdPerMillion: qwen4ApiComparison.outputUsdPerMillion,
    },
    ...apiInputRates.map(({ id, label, usdPerMillion }) => ({
      label,
      tokens: Math.round(output * Number(mix[id])),
      usdPerMillion,
    })),
  ];
  const totalTokens = categories.reduce((sum, each) => sum + each.tokens, 0);
  if (!Number.isSafeInteger(totalTokens)) return null;

  const rows = categories.map(({ label, tokens, usdPerMillion }) => ({
    label,
    tokens,
    cost: (tokens * usdPerMillion) / 1e6,
  }));
  return {
    rows,
    totalTokens,
    totalCost: rows.reduce((sum, each) => sum + each.cost, 0),
  };
}
