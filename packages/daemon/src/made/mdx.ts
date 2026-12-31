import type { Block } from '@nightwatch/shared';
import { Parser, type Expression, type Node, type Options } from 'acorn';
import jsx from 'acorn-jsx';

/**
 * Pages are written in MDX, but only as data: Markdown, and components with
 * plain values. The words between components are never read as code, so a `<`
 * or `{` in them is only text, where MDX itself would refuse the page.
 */

export interface Part {
  block: Block;
  /** Where it starts, counted from 1. */
  line: number;
}
export interface Problem {
  line: number;
  text: string;
}

const JsxParser = Parser.extend(jsx());
const options: Options = { ecmaVersion: 'latest', locations: true };

/** What acorn-jsx adds to the nodes acorn knows. */
type JsxNode =
  | Expression
  | { type: 'JSXExpressionContainer'; expression: JsxNode }
  | { type: 'JSXEmptyExpression' | 'JSXElement' | 'JSXFragment' };
interface JsxElement extends Node {
  openingElement: {
    attributes: {
      type: 'JSXAttribute' | 'JSXSpreadAttribute';
      name: { type: string; name: string };
      value: JsxNode | null;
    }[];
  };
}

const PLAIN =
  'Give it plain values only: text, numbers, true or false, lists and objects.';

function plain(node: JsxNode): unknown {
  switch (node.type) {
    case 'JSXExpressionContainer':
      return plain(node.expression);
    case 'Literal':
      if (node.regex || node.bigint) break;
      return node.value;
    case 'TemplateLiteral':
      if (node.expressions.length) break;
      return node.quasis[0]?.value.cooked;
    case 'UnaryExpression': {
      const value = plain(node.argument);
      if (node.operator !== '-' || typeof value !== 'number') break;
      return -value;
    }
    case 'ArrayExpression':
      return node.elements.map(each => {
        if (!each || each.type === 'SpreadElement') throw new Error(PLAIN);
        return plain(each);
      });
    case 'ObjectExpression':
      return Object.fromEntries(
        node.properties.map(each => {
          if (
            each.type !== 'Property' ||
            each.kind !== 'init' ||
            each.computed ||
            each.shorthand
          )
            throw new Error(PLAIN);
          const { key } = each;
          const name = key.type === 'Identifier' ? key.name : plain(key);
          return [String(name), plain(each.value)];
        }),
      );
  }
  throw new Error(PLAIN);
}

/** Where a tag that opens here ends, or -1. A `>` inside a value isn't it. */
function endOfTag(text: string, start: number): number {
  let depth = 0;
  let quote = '';
  for (let at = start; at < text.length; at++) {
    const char = text.charAt(at);
    if (quote) {
      // Only text inside braces is JavaScript, where \" is not the end.
      if (char === '\\' && depth) at++;
      else if (char === quote) quote = '';
    } else if (char === '"' || char === "'" || (char === '`' && depth))
      quote = char;
    else if (char === '{') depth++;
    else if (char === '}') depth--;
    else if (char === '>' && depth <= 0) return at + 1;
  }
  return -1;
}

const lineAt = (text: string, at: number) =>
  text.slice(0, at).split('\n').length;

/** Code, which is shown as it is, or the start of a component or module line. */
const notable = new RegExp(
  [
    /^ {0,3}(?<fence>`{3,}|~{3,})[^\n]*(?:\n[^]*?(?:^ {0,3}\k<fence>[`~]*[ \t]*$|$(?![^]))|$)/,
    /(?<!`)(?<ticks>`+)(?!`)(?:(?!\n[ \t]*\n)[^])*?(?<!`)\k<ticks>(?!`)/,
    /\\</,
    /^(?<module>import|export)\s+(?:['"][^'"\n]+['"]|[^\n]*\sfrom\s+['"]|(?:const|let|var|function|class|default)\b)/,
    /<(?<name>[A-Z][A-Za-z0-9_]*)(?=[\s/>])/,
  ]
    .map(({ source }) => source)
    .join('|'),
  'gm',
);

/** Reads a tag's values. The tag has nothing inside and closes itself. */
function paramsOf(tag: string): Record<string, unknown> {
  const element = JsxParser.parseExpressionAt(
    tag,
    0,
    options,
  ) as unknown as JsxElement;
  return Object.fromEntries(
    element.openingElement.attributes.map(({ type, name, value }) => {
      if (type !== 'JSXAttribute' || name.type !== 'JSXIdentifier')
        throw new Error(PLAIN);
      return [name.name, value === null ? true : plain(value)];
    }),
  );
}

/** Splits a page into its words and components, or says what is wrong. */
export function readMdx(body: string): { parts: Part[]; problems: Problem[] } {
  // A model used to lists may still write one out, and seldom without a slip.
  if (/^\s*(?:\[\s*["{]|\{\s*")/.test(body) && !/^\s*\[[^\]\n]*\]\(/.test(body))
    return {
      parts: [],
      problems: [
        { line: 1, text: 'This is JSON. Write the page itself, as MDX.' },
      ],
    };
  const parts: Part[] = [];
  const problems: Problem[] = [];
  let from = 0;
  const words = (to: number) => {
    const text = body.slice(from, to);
    const block = text.trim();
    if (!block) return;
    const start = from + text.length - text.trimStart().length;
    parts.push({ block, line: lineAt(body, start) });
  };
  notable.lastIndex = 0;
  for (let found; (found = notable.exec(body));) {
    const { module, name } = found.groups ?? {};
    const { index } = found;
    const line = lineAt(body, index);
    if (module)
      problems.push({
        line,
        text: `Leave out ${module}. Components are there without it.`,
      });
    if (!name) continue;
    const wrong = (text: string, offset = 0) =>
      problems.push({ line: line + offset, text: `${name}: ${text}` });
    words(index);
    let end = endOfTag(body, index);
    if (end === -1) {
      wrong('This tag is never closed. Check its quotes and brackets.');
      return { parts, problems };
    }
    let tag = body.slice(index, end);
    if (!tag.endsWith('/>')) {
      const close = `</${name}>`;
      const inside = body.slice(end);
      const closing = inside.indexOf(close);
      if (closing === -1) wrong('End the tag with />.');
      else {
        if (inside.slice(0, closing).trim())
          wrong('It takes nothing inside. Put words before or after it.');
        end += closing + close.length;
      }
      tag = `${tag.slice(0, -1)}/>`;
    }
    try {
      parts.push({ block: { component: name, params: paramsOf(tag) }, line });
    } catch (error) {
      const { message, loc } = error as Error & { loc?: { line: number } };
      wrong(
        message.replace(/ \(\d+:\d+\)$/, '.').replace(/\.\.$/, '.'),
        (loc?.line ?? 1) - 1,
      );
    }
    from = end;
    notable.lastIndex = end;
  }
  words(body.length);
  return { parts, problems };
}
