import {
  appDrawn,
  library,
  type Block,
  type Drawn,
  type ReadyName,
} from '@nightwatch/shared';
import { readFileSync } from 'node:fs';
import { transform } from 'sucrase';
import { beside } from '../beside.ts';
import { withoutMarkdown } from '../search.ts';
import { clip } from '../tool.ts';
import { runScript, scriptError } from './scripts.ts';

export const isReady = (name: string): name is ReadyName =>
  Object.hasOwn(library, name);
export const isAppDrawn = (name: string) =>
  appDrawn.some(taken => name.toLowerCase().startsWith(taken.toLowerCase()));

/** The source of a ready-made component, for an agent that wants its own. */
export function readySource(name: string): string {
  const file = beside(
    `library/${name}.tsx`,
    `packages/components/library/${name}.tsx`,
  );
  if (!isReady(name) || !file) throw new Error(`There is no ${name}.`);
  return readFileSync(file, 'utf8').trim();
}

/** React as agents write it, as plain JavaScript the page can run. */
export function compile(code: string): string {
  const plain = code
    .replaceAll(/^\s*import\s(?:[^;'"]*\sfrom\s*)?['"][^'"\n]*['"];?/gm, '')
    .replaceAll(/^export\s+(default\s+)?/gm, '');
  return transform(plain, {
    transforms: ['jsx', 'typescript'],
    jsxRuntime: 'classic',
    production: true,
  }).code;
}

/**
 * Just enough of React to see whether a component works and what it says,
 * inside the same sandbox as everything else an agent writes.
 */
const reader = `
const React = {
  Fragment: 'Fragment',
  createElement: (type, props, ...children) => ({ type, props: { ...props, ...(children.length ? { children } : {}) } }),
  useState: first => [typeof first === 'function' ? first() : first, () => {}],
  useMemo: make => make(), useCallback: f => f, useRef: current => ({ current }),
  useEffect: () => {}, useId: () => 'id',
};
const { useState, useMemo, useCallback, useRef, useEffect, useId } = React;
const blocks = new Set(['p', 'div', 'tr', 'li', 'h1', 'h2', 'h3', 'figcaption']);
function read(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(read).join('');
  if (typeof node !== 'object') return String(node);
  if (typeof node.type === 'function') return read(node.type(node.props));
  if (typeof node.type !== 'string') throw new Error('An object can’t be shown as text: ' + JSON.stringify(node).slice(0, 120));
  return read(node.props.children) + (blocks.has(node.type) ? '\\n' : ' ');
}`;

/** Plenty to find a page by. */
const MOST_KEPT = 20_000;

/** What broke, and which part it was if that is known, counted from 0. */
interface Broken {
  error: string;
  part?: number;
}

/** Tries a page before anyone sees it. Gives what it says, or what broke. */
export async function tryPage(
  blocks: Block[],
  sources: Record<string, string>,
): Promise<{ text: string } | Broken> {
  const said = blocks.map(block =>
    typeof block === 'string' ? withoutMarkdown(block) : '',
  );
  const drawn = blocks.flatMap((block, at) =>
    typeof block === 'string' ? [] : [{ ...block, at }],
  );
  if (drawn.length) {
    const tried = await draw(drawn, sources);
    if ('error' in tried) return tried;
    for (const [index, { at }] of drawn.entries())
      said[at] = tried.texts[index] ?? '';
  }
  return { text: said.join('\n').trim().slice(0, MOST_KEPT) };
}

async function draw(
  parts: (Drawn & { at: number })[],
  sources: Record<string, string>,
): Promise<{ texts: string[] } | Broken> {
  const names = new Set([
    ...Object.keys(library),
    ...parts.map(({ component }) => component),
  ]);
  try {
    // The agent's own come last, so they can use the ready ones.
    const code = [...names].map(
      name =>
        `const ${name} = (() => { ${compile(sources[name] ?? readySource(name))}\nreturn ${name}; })();`,
    );
    const result = await runScript(
      `${reader}\n${code.join('\n')}
      return [${parts.map(({ component }, index) => `[${component}, params_[${index}]]`).join(', ')}]
        .map(([component, params]) => {
          try {
            return { text: read(React.createElement(component, params)).replaceAll(/ +/g, ' ').replaceAll(/ *\\n\\s*/g, '\\n').trim() };
          } catch (error) {
            return { error: String(error?.message ?? error) };
          }
        });`,
      [],
      { params_: parts.map(({ params }) => params) },
      20_000,
    );
    const error = scriptError(result);
    if (error || !result.ok) return { error: error ?? 'It gave nothing.' };
    const each = result.value as { text?: string; error?: string }[];
    const failed = each.findIndex(one => one.error !== undefined);
    const broken = parts[failed];
    return broken
      ? { error: clip(each[failed]?.error ?? '', 2000), part: broken.at }
      : { texts: each.map(({ text = '' }) => text) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
