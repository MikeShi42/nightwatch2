import * as v from 'valibot';
import { MOST_TEXT } from './config.ts';

/** What agents build for themselves: tools they call, and parts of a page. */
export type MadeKind = 'tool' | 'component';

export const toolName = /^[a-z][a-z0-9_]{2,40}$/;
export const componentName = /^[A-Z][A-Za-z0-9]{2,40}$/;

export const MadeInputSchema = v.object({
  name: v.pipe(v.string(), v.regex(/^[A-Za-z_][A-Za-z0-9_]{0,40}$/)),
  kind: v.picklist(['text', 'number', 'yes_no', 'list']),
  about: v.optional(v.pipe(v.string(), v.maxLength(MOST_TEXT)), ''),
  optional: v.optional(v.boolean(), false),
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

/** The components every page can use. Agents fill them in, or copy them. */
export const library = {
  Text: 'text: paragraphs of plain text',
  Facts: 'rows: [{name, value}]',
  Stats: 'items: [{value, name}], up to 4 big numbers',
  Bars: 'title, rows: [{name, value: number, plan?: number, label?, note?}], legend?: what the plan mark means',
  Table: 'columns: [text], rows: [[text]]',
  Line: 'title, points: [{name, value: number}], unit?: such as $',
  Timeline: 'items: [{time, title, detail?}]',
} as const;

/** Names the app draws itself. Nothing an agent makes may be called this. */
export const appDrawn = [
  ...['Permission', 'List', 'Connect', 'Progress', 'WorkLog', 'Agent'],
  ...['Receipt', 'NextSteps', 'Message', 'Batch', 'Problem'],
];

/** One part of a page: a component and what to fill it with. */
export interface Block {
  component: string;
  params: Record<string, unknown>;
}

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
