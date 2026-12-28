import { appDrawn, library, type Block } from '@nightwatch/shared';
import { readFileSync } from 'node:fs';
import { transform } from 'sucrase';
import { beside } from '../beside.ts';
import { runScript, scriptError, resultInWords } from './scripts.ts';

export const isReady = (name: string) => Object.hasOwn(library, name);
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

/** Tries a page before anyone sees it. Gives what it says, or what broke. */
export async function tryPage(
  blocks: Block[],
  sources: Record<string, string>,
): Promise<{ text: string } | { error: string }> {
  try {
    const parts = [...new Set(blocks.map(({ component }) => component))].map(
      name =>
        `const ${name} = (() => { ${compile(sources[name] ?? readySource(name))}\nreturn ${name}; })();`,
    );
    const ready = Object.keys(library)
      .filter(name => !blocks.some(({ component }) => component === name))
      .map(
        name =>
          `const ${name} = (() => { ${compile(readySource(name))}\nreturn ${name}; })();`,
      );
    const result = await runScript(
      `${reader}\n${[...ready, ...parts].join('\n')}
      return [${blocks.map(({ component }, index) => `React.createElement(${component}, blocks_[${index}])`).join(', ')}]
        .map(read).join('\\n').replaceAll(/ +/g, ' ').replaceAll(/ *\\n\\s*/g, '\\n').trim();`,
      [],
      { blocks_: blocks.map(({ params }) => params) },
      20_000,
    );
    const error = scriptError(result);
    return error ? { error } : { text: resultInWords(result) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
