import { pageColors, type Drawn } from '@nightwatch/shared';
import type { Drawing, Flaw, Look, Web } from '../web/web.ts';

/** How wide a page is in a chat, and in the smallest window. */
const USUAL = 670;
const NARROW = 380;
const MOST_FLAWS = 6;

/** What a person would see in some components, in words an agent can act on. */
export interface Seen {
  /** It didn't draw at all. */
  broken?: string;
  /** Bad enough that nobody should be shown it. */
  bad: string[];
  minor: string[];
  picture?: string;
  /** Why nobody could look. */
  unseen?: string;
}

const quoted = (texts: string[]) => {
  const all = [...new Set(texts)];
  const some = all.slice(0, 3).map(text => `“${text}”`);
  const more = all.length - some.length;
  return `${some.join(', ')}${more ? ` and ${more} more` : ''}`;
};

type Contrast = Extract<Flaw, { kind: 'contrast' }>;
const isContrast = (flaw: Flaw): flaw is Contrast => flaw.kind === 'contrast';

/** Text in the same two colors is one thing to mend. */
function contrastWords(flaws: Contrast[]): string[] {
  const alike = Map.groupBy(
    flaws,
    each => `${each.color} ${each.background} ${each.chosen}`,
  );
  return [...alike.values()].flatMap(group => {
    const [first] = group;
    if (!first) return [];
    const { color, background, ratio, chosen, severe } = first;
    return [
      `${quoted(group.map(({ text }) => text))}: ${severe ? 'can’t be read' : 'hard to read'}, ${color} on ${background} is ${ratio}:1 and needs 4.5:1. ${
        chosen
          ? 'Use color variables for both the text and what is behind it.'
          : 'The text has the page’s own color, which doesn’t suit the background you gave it. Use a color variable such as var(--panel) for the background.'
      }`,
    ];
  });
}

function layoutWords(flaws: Flaw[]): string[] {
  const of = (kind: 'outside' | 'cut' | 'scrolls') =>
    flaws.flatMap(flaw => (flaw.kind === kind ? [flaw.text] : []));
  const say = (texts: string[], what: string) =>
    texts.length ? [`${quoted(texts)}: ${what}`] : [];
  return [
    ...flaws.flatMap(flaw =>
      flaw.kind === 'overlap'
        ? [
            `“${flaw.text}” is drawn over “${flaw.other}”. Give them room, or let them wrap.`,
          ]
        : [],
    ),
    ...say(
      of('outside'),
      'goes past the edge of the page. Let it wrap or shrink.',
    ),
    ...say(of('cut'), 'is cut off. Let it wrap, or make its box bigger.'),
    ...flaws.flatMap(flaw =>
      flaw.kind === 'touching'
        ? [`“${flaw.other}” touches the box around “${flaw.text}”. Add a gap.`]
        : [],
    ),
    ...say(of('scrolls'), 'has to be scrolled sideways to be seen.'),
    ...(flaws.some(({ kind }) => kind === 'empty')
      ? ['Nothing can be seen. It drew no text and has no height.']
      : []),
  ];
}

const few = (lines: string[]) => {
  const all = [...new Set(lines)];
  return all.length > MOST_FLAWS
    ? [
        ...all.slice(0, MOST_FLAWS),
        `And ${all.length - MOST_FLAWS} more like these.`,
      ]
    : all;
};
const isBad = (flaw: Flaw) =>
  isContrast(flaw)
    ? flaw.severe
    : ['overlap', 'outside', 'empty'].includes(flaw.kind);

/**
 * Draws components the way the app will, and says what looks wrong: in the
 * dark the app has now, in a narrow window, and with light colors.
 */
export async function lookAt(
  draw: Web['draw'],
  parts: Drawn[],
  code: Record<string, string>,
  picture: boolean,
): Promise<Seen> {
  const as = (
    scheme: Drawing['scheme'],
    width: number,
    shoot = false,
  ): Promise<Look> =>
    draw({
      parts,
      code,
      scheme,
      colors: pageColors[scheme],
      width,
      picture: shoot,
    });
  try {
    const usual = await as('dark', USUAL, picture);
    const [error] = usual.errors;
    if (error)
      return {
        broken: `${error.component}: ${error.error}`,
        bad: [],
        minor: [],
      };
    const narrow = await as('dark', NARROW);
    const light = await as('light', USUAL);

    // The same thing in another window or other colors is said once.
    const key = (flaw: Flaw) =>
      [
        flaw.kind,
        'text' in flaw ? flaw.text : '',
        'other' in flaw ? flaw.other : '',
      ].join('\n');
    const known = new Set(usual.flaws.map(key));
    const fresh = (flaws: Flaw[]) =>
      flaws.filter(each => !known.has(key(each)));
    const tight = fresh(narrow.flaws).filter(each => !isContrast(each));
    const inLight = fresh(light.flaws).filter(isContrast);
    const words = (flaws: Flaw[]) => [
      ...contrastWords(flaws.filter(isContrast)),
      ...layoutWords(flaws),
    ];
    const under = (where: string, lines: string[]) =>
      lines.map(line => `${where}, ${line}`);
    return {
      bad: few([
        ...words(usual.flaws.filter(isBad)),
        ...under(
          'In a narrow window',
          words(tight.filter(({ kind }) => kind === 'overlap')),
        ),
      ]),
      minor: few([
        ...words(usual.flaws.filter(each => !isBad(each))),
        ...under(
          'In a narrow window',
          words(tight.filter(({ kind }) => kind !== 'overlap')),
        ),
        ...under('With light colors', words(inLight)),
      ]),
      ...(usual.picture ? { picture: usual.picture } : {}),
    };
  } catch (error) {
    return {
      bad: [],
      minor: [],
      unseen: error instanceof Error ? error.message : String(error),
    };
  }
}

/** What an agent hears about how something looks. */
export function seenInWords({ bad, minor, picture, unseen }: Seen): string {
  const list = (lines: string[]) => lines.map(line => `- ${line}`).join('\n');
  if (unseen) return `How it looks couldn’t be checked: ${unseen}`;
  return [
    bad.length && `Looks wrong:\n${list(bad)}`,
    minor.length && `Could look better:\n${list(minor)}`,
    !bad.length &&
      !minor.length &&
      'Nothing overlaps, is cut off or is hard to read, in a wide or narrow window, with dark or light colors.',
    picture && 'The picture shows it as the user will see it.',
  ]
    .filter(Boolean)
    .join('\n');
}
