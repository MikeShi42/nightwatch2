import * as v from 'valibot';
import { MOST_TEXT } from './config.ts';

/** What agents build for themselves: tools they call, and parts of a page. */
export type MadeKind = 'tool' | 'component';

export const toolName = /^[a-z][a-z0-9_]{2,40}$/;
export const componentName = /^[A-Z][A-Za-z0-9]{2,40}$/;

/** What one input can be, apart from rows. */
const plainKinds = [
  ...(['text', 'number', 'yes_no'] as const),
  ...(['text_list', 'number_list'] as const),
] as const;
const input = {
  name: v.pipe(v.string(), v.regex(/^[A-Za-z_][A-Za-z0-9_]{0,40}$/)),
  about: v.optional(v.pipe(v.string(), v.maxLength(MOST_TEXT)), ''),
  optional: v.optional(v.boolean(), false),
};
export const MadeInputSchema = v.object({
  ...input,
  kind: v.pipe(
    v.picklist([...plainKinds, 'rows']),
    v.description('rows is a list of objects. Say what each has in columns.'),
  ),
  columns: v.optional(
    v.pipe(
      v.array(v.object({ ...input, kind: v.picklist(plainKinds) })),
      v.description('Only for rows, and needed there'),
    ),
    [],
  ),
});
export type MadeInput = v.InferOutput<typeof MadeInputSchema>;

/** agents/<id>/tools/<name>.json, next to the code itself. */
export const MadeFileSchema = v.object({
  title: v.pipe(v.string(), v.minLength(1)),
  about: v.string(),
  inputs: v.optional(v.array(MadeInputSchema), []),
  /** Input it is known to work with. */
  example: v.optional(v.record(v.string(), v.unknown()), {}),
});
export type MadeFile = v.InferOutput<typeof MadeFileSchema>;

const words = v.string();
const wordsOrNumber = v.union([v.string(), v.number()]);

/**
 * The components every page can use, and exactly what each takes. The model is
 * shown these shapes, calls are checked against them, and the components have
 * to accept them. Words and tables need none: they are Markdown.
 */
export const library = {
  Stats: v.pipe(
    v.strictObject({
      items: v.pipe(
        v.array(v.strictObject({ value: wordsOrNumber, name: words })),
        v.minLength(1),
        v.maxLength(4),
      ),
    }),
    v.description('Up to 4 big numbers'),
  ),
  Bars: v.pipe(
    v.strictObject({
      title: v.exactOptional(words),
      rows: v.pipe(
        v.array(
          v.strictObject({
            name: words,
            value: v.number(),
            plan: v.exactOptional(v.number()),
            label: v.exactOptional(words),
            note: v.exactOptional(words),
          }),
        ),
        v.minLength(1),
      ),
      legend: v.exactOptional(
        v.pipe(words, v.description('What the plan mark means')),
      ),
    }),
    v.description('A bar for each row, against a plan if there is one'),
  ),
  Line: v.pipe(
    v.strictObject({
      title: v.exactOptional(words),
      points: v.pipe(
        v.array(v.strictObject({ name: words, value: v.number() })),
        v.minLength(1),
      ),
      unit: v.exactOptional(
        v.pipe(words, v.description('Goes before each value, such as $')),
      ),
    }),
    v.description('How one number changed over time'),
  ),
  Timeline: v.pipe(
    v.strictObject({
      items: v.pipe(
        v.array(
          v.strictObject({
            time: words,
            title: words,
            detail: v.exactOptional(words),
          }),
        ),
        v.minLength(1),
      ),
    }),
    v.description('What happens when, in order'),
  ),
};
export type ReadyName = keyof typeof library;
export type ReadyParams<Name extends ReadyName> = v.InferOutput<
  (typeof library)[Name]
>;

/** Names the app draws itself. Nothing an agent makes may be called this. */
export const appDrawn = [
  ...['Permission', 'List', 'Connect', 'Progress', 'WorkLog', 'Agent'],
  ...['Receipt', 'NextSteps', 'Message', 'Batch', 'Problem'],
];

/** A component and what to fill it with. */
export interface Drawn {
  component: string;
  params: Record<string, unknown>;
}
/** One part of a page: Markdown, or a component. */
export type Block = string | Drawn;

export interface PageSummary {
  id: string;
  agentId: string;
  title: string;
  summary: string;
  buttons: string[];
  links: { label: string; url: string }[];
  /** What it was made from, in the agent's words. */
  from: string;
  createdAt: number;
}

/** A page with everything needed to draw it. Code is ready to run. */
export interface PageView extends PageSummary {
  blocks: Block[];
  code: Record<string, string>;
  /** Each look the agent's own part has had, newest first. */
  versions: { id: number; component: string; at: number; current: boolean }[];
}
