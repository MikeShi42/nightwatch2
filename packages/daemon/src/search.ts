import type { ChatEntry, FoundMessage } from '@nightwatch/shared';

const MOST = 20;
const BEFORE = 40;
const AFTER = 140;

/** What an agent wrote, close to how it reads on screen. */
export const withoutMarkdown = (text: string) =>
  text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:#+|>|[-*])\s+/gm, '')
    // The line under a table's head, then the bars around its cells.
    .replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+(?:\s*:?-+:?\s*)?$\n?/gm, '')
    .replace(/^\s*\|.*$/gm, row =>
      row
        .split('|')
        .map(cell => cell.trim())
        .filter(Boolean)
        .join(' '),
    )
    .replace(/\*\*|`/g, '');

type Report = { title: string; text: string } | undefined;

/** What an entry says and who said it, if it is something to read. */
function said(
  entry: ChatEntry,
  report: (pageId: string) => Report,
): (Pick<FoundMessage, 'from' | 'title'> & { text: string }) | undefined {
  switch (entry.kind) {
    case 'user':
      return { from: 'user', text: entry.text };
    case 'agent':
      return { from: 'agent', text: withoutMarkdown(entry.text) };
    case 'agent-message':
      return { from: 'other agent', text: withoutMarkdown(entry.text) };
    case 'page': {
      const page = report(entry.pageId);
      return (
        page && {
          from: 'report',
          title: page.title,
          // Its lines are headings, rows and cells, which don't read as one.
          text: page.text
            .trim()
            .split(/\s*\n\s*/)
            .join(' · '),
        }
      );
    }
    default:
      return undefined;
  }
}

const anyCase = (words: string) =>
  new RegExp(words.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), 'iu');

/**
 * Messages and reports that have every word, newest first. The work in between
 * doesn't count.
 */
export function searchChats(
  chats: { agentId: string; entries: ChatEntry[] }[],
  text: string,
  report: (pageId: string) => Report,
): FoundMessage[] {
  const phrase = text.trim().replace(/\s+/g, ' ');
  if (!phrase) return [];
  const whole = anyCase(phrase);
  const words = phrase.split(' ').map(anyCase);
  return chats
    .flatMap(({ agentId, entries }) =>
      entries.flatMap((entry): FoundMessage[] => {
        const by = said(entry, report);
        if (!by || !('at' in entry)) return [];
        const plain = by.text.replace(/\s+/g, ' ').trim();
        if (!words.every(word => word.test(plain))) return [];
        const hit = whole.exec(plain) ?? words[0]?.exec(plain);
        if (!hit) return [];
        const end = hit.index + hit[0].length;
        const start = Math.max(0, hit.index - BEFORE);
        return [
          {
            agentId,
            entryId: entry.id,
            from: by.from,
            ...(by.title ? { title: by.title } : {}),
            at: entry.at,
            before: (start ? '…' : '') + plain.slice(start, hit.index),
            match: hit[0],
            after:
              plain.slice(end, end + AFTER) +
              (plain.length > end + AFTER ? '…' : ''),
          },
        ];
      }),
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, MOST);
}
