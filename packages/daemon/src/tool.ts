import type { ToolDefinition } from '@flue/runtime';
import { MOST_TEXT } from '@nightwatch/shared';
import * as v from 'valibot';

export type AnyTool = ToolDefinition;

/** What a tool gives back when words aren't all of it. */
export interface Shown {
  output: (
    | { type: 'text'; text: string }
    | { type: 'image'; data: string; mimeType: string }
  )[];
}
/** Only the words, for where a picture can't go. */
export const wordsOf = (result: unknown): string =>
  typeof result === 'object' && result !== null && 'output' in result
    ? (result as Shown).output
        .flatMap(part => (part.type === 'text' ? [part.text] : []))
        .join('\n')
    : String(result);

/** A tool whose input is checked, and typed from the same description. */
export const tool = <
  T extends v.GenericSchema<Record<string, unknown>>,
>(definition: {
  name: string;
  description: string;
  input: T;
  run: (data: v.InferOutput<T>) => Promise<string | Shown> | string;
}): AnyTool =>
  ({
    ...definition,
    run: async ({ data }: { data: v.InferOutput<T> }) => definition.run(data),
  }) as unknown as AnyTool;

const guide = (aim: number, about: string) =>
  `${about}${/[.!?]$/.test(about) ? '' : '.'} Aim for under ${String(aim)} characters.`;

/**
 * Text an agent writes for the user. The length is advice, so what runs over
 * is kept whole. The limit is only there to stop a model that repeats itself
 * without end. Anything a JSON Schema can't say, such as `v.transform`, would
 * hide the advice from the model.
 */
export const prose = (aim: number, about: string) =>
  v.pipe(
    v.string(),
    v.trim(),
    v.minLength(1),
    v.maxLength(MOST_TEXT),
    v.description(guide(aim, about)),
  );

/**
 * Holds back output that would crowd everything else out of the model's
 * context, and says so, since an agent can't miss what it isn't told about.
 */
export const cut = (text: string, most: number, instead: string) =>
  text.length > most
    ? `${text.slice(0, most)}\n(Cut here. ${text.length - most} more characters. ${instead})`
    : text;

/** For previews of what can be seen in full elsewhere, and names from outside. */
export const clip = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;

/** What an agent hears when a call is held. */
export const waiting =
  'Waiting for the user to say yes. The held action has not happened yet. Continue only with steps that can succeed without it. Tell the user what is pending and end this turn if no independent work remains. Nightwatch will send the outcome in a later turn.';
