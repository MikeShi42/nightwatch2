import {
  CodemodeSandbox,
  loadQuickJSWasm,
  type CodemodeResult,
} from '@earendil-works/pi-codemode';
import type { MadeInput } from '@nightwatch/shared';
import { pathToFileURL } from 'node:url';
import { beside } from '../beside.ts';
import { clip, cut, type AnyTool } from '../tool.ts';

/** Working out something is quick. Waiting for pages or email is not. */
const LONGEST = 3 * 60_000;
const MEMORY = 128 * 1024 * 1024;
const MOST_OUTPUT = 20_000;

const wasm = beside('quickjs.wasm');
const worker = beside('codemode-worker.mjs');

/**
 * Runs an agent's JavaScript with Pi's sandbox. It has no files, no network
 * and no clock of its own to wait on: all it can do is call the tools it is
 * given, and those check the agent's permissions as always.
 */
export async function runScript(
  code: string,
  tools: AnyTool[],
  globals: Record<string, unknown> = {},
  timeoutMs = LONGEST,
): Promise<CodemodeResult> {
  const sandbox = new CodemodeSandbox({
    timeoutMs,
    memoryLimitBytes: MEMORY,
    ...(wasm ? { wasm: loadQuickJSWasm(wasm) } : {}),
    ...(worker ? { workerUrl: pathToFileURL(worker) } : {}),
    tools: tools.map(each => ({
      name: each.name,
      ...(each.description ? { description: each.description } : {}),
      async execute(args: unknown) {
        const { name, input } = each;
        const checked = await input?.['~standard'].validate(args ?? {});
        if (checked?.issues)
          throw new Error(
            `${name}: ${checked.issues.map(({ message }) => message).join(' ')}`,
          );
        const { run } = each as unknown as {
          run: (call: { data: unknown }) => unknown;
        };
        return run({ data: checked ? checked.value : args });
      },
    })),
  });
  try {
    const given = Object.entries(globals)
      .map(([name, value]) => `const ${name} = ${JSON.stringify(value)};`)
      .join(' ');
    return await sandbox.execute(`${given}\n${code}`);
  } finally {
    await sandbox.close();
  }
}

/** What the script printed and gave back, as the agent reads it. */
export function resultInWords(result: CodemodeResult): string {
  const lines = result.output.flatMap(item =>
    item.type === 'text' ? [item.text] : [],
  );
  if (result.ok && result.value !== undefined)
    lines.push(
      typeof result.value === 'string'
        ? result.value
        : JSON.stringify(result.value, null, 1),
    );
  return cut(
    lines.join('\n') || 'It ran, and gave nothing back.',
    MOST_OUTPUT,
    'Return less to see it all.',
  );
}

export const scriptError = (result: CodemodeResult): string | null =>
  result.ok ? null : clip(result.error.message, 2000);

/** The inputs a tool declared, as the schema models are shown. */
export function inputSchema(inputs: MadeInput[]) {
  const kinds = {
    text: { type: 'string' },
    number: { type: 'number' },
    yes_no: { type: 'boolean' },
    list: { type: 'array' },
  } as const;
  const schema = {
    type: 'object',
    properties: Object.fromEntries(
      inputs.map(({ name, kind, about }) => [
        name,
        { ...kinds[kind], ...(about ? { description: about } : {}) },
      ]),
    ),
    required: inputs.flatMap(({ name, optional }) => (optional ? [] : [name])),
  };
  const fits = {
    text: (value: unknown) => typeof value === 'string',
    number: (value: unknown) => typeof value === 'number',
    yes_no: (value: unknown) => typeof value === 'boolean',
    list: Array.isArray,
  };
  return {
    '~standard': {
      version: 1 as const,
      vendor: 'nightwatch',
      validate(value: unknown) {
        const given = (value ?? {}) as Record<string, unknown>;
        const wrong = inputs.filter(({ name, kind, optional }) =>
          given[name] === undefined ? !optional : !fits[kind](given[name]),
        );
        return wrong.length
          ? {
              issues: wrong.map(({ name, kind }) => ({
                message: `${name} has to be ${kind.replace('_', ' or ')}.`,
              })),
            }
          : { value: given };
      },
      jsonSchema: { input: () => schema, output: () => schema },
    },
  };
}
