import type { ToolDefinition } from '@flue/runtime';
import * as v from 'valibot';

export type AnyTool = ToolDefinition;

/** A tool whose input is checked, and typed from the same description. */
export const tool = <
  T extends v.GenericSchema<Record<string, unknown>>,
>(definition: {
  name: string;
  description: string;
  input: T;
  run: (data: v.InferOutput<T>) => Promise<string> | string;
}): AnyTool =>
  ({
    ...definition,
    run: async ({ data }: { data: v.InferOutput<T> }) => definition.run(data),
  }) as unknown as AnyTool;

export const clip = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;

/** What an agent hears when a call is held. */
export const waiting =
  'Waiting for the user to say yes. The held action has not happened yet. Continue only with steps that can succeed without it. Tell the user what is pending and end this turn if no independent work remains. Nightwatch will send the outcome in a later turn.';
