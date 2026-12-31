import {
  startsTurn,
  type Block,
  type ChatEntry,
  type ChatLink,
} from '@nightwatch/shared';
import { withoutMarkdown } from './search.ts';

const address = String.raw`https?:\/\/(?:[^\s()<>]|\([^\s()<>]*\))+`;
/** Code and pictures come first, because no link in them is one to follow. */
const linkOrNot = new RegExp(
  [
    '```[^]*?(?:```|$)|`[^`\\n]*`',
    String.raw`!\[[^\]]*\]\([^)]*\)`,
    String.raw`\[(?<label>(?:[^[\]]|\[[^[\]]*\])*)\]\(<?(?<url>${address})>?(?:\s+["'][^\n]*?["'])?\)`,
    `(?<bare>${address})`,
  ].join('|'),
  'g',
);

/** The links in Markdown, in order. */
export const linksIn = (text: string): ChatLink[] =>
  [...text.matchAll(linkOrNot)].flatMap(({ groups = {} }) => {
    // What ends a sentence isn't part of an address in it.
    const url = groups.url ?? groups.bare?.replace(/[.,;:!?'"*_~\]|]+$/, '');
    if (!url || !URL.canParse(url)) return [];
    const label = withoutMarkdown(groups.label ?? '').trim();
    return [{ label: label || url.replace(/^https?:\/\/(?:www\.)?/, ''), url }];
  });

/**
 * Ends each turn with every link the agent gave in it, on pages too, so agents
 * only have to link where they use a source. A turn under way gets its links
 * once it is over.
 */
export function withLinks(
  entries: ChatEntry[],
  blocksOf: (pageId: string) => Block[],
  busy: boolean,
): ChatEntry[] {
  const shown: ChatEntry[] = [];
  let links = new Map<string, ChatLink>();
  const end = () => {
    const last = shown.at(-1);
    if (last && links.size)
      shown.push({
        kind: 'links',
        id: `links-${last.id}`,
        links: [...links.values()],
        at: last.kind === 'work' ? (last.endedAt ?? last.startedAt) : last.at,
        ...(last.run ? { run: last.run } : {}),
      });
    links = new Map();
  };
  for (const entry of entries) {
    if (startsTurn(entry)) end();
    shown.push(entry);
    const texts =
      entry.kind === 'agent'
        ? [entry.text]
        : entry.kind === 'page'
          ? blocksOf(entry.pageId)
          : [];
    for (const text of texts)
      if (typeof text === 'string')
        for (const link of linksIn(text))
          if (!links.has(link.url)) links.set(link.url, link);
  }
  if (!busy) end();
  return shown;
}
