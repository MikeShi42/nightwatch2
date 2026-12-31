import type { Block, PageSummary, PageView } from '@nightwatch/shared';
import type { Store } from '../store.ts';
import type { Made, MadeThing } from './made.ts';
import { compile } from './render.ts';

export interface StoredPage extends PageSummary {
  name: string;
  blocks: Block[];
  /** Which version of each of the agent's own components it was made with. */
  looks: Record<string, number>;
  /** What it says once drawn, for search. Missing if that isn't known. */
  text?: string | undefined;
  /** The page that took its place, once the agent corrected it. */
  replacedBy?: string | undefined;
}

/** Every word and number a part is filled with. */
const wordsIn = (value: unknown): string[] =>
  typeof value === 'string' || typeof value === 'number'
    ? [String(value)]
    : value && typeof value === 'object'
      ? Object.values(value).flatMap(wordsIn)
      : [];

/** All a page says, from its title down. */
export const pageText = (page: StoredPage): string =>
  [
    page.title,
    page.summary,
    page.text ??
      wordsIn(
        page.blocks.map(block =>
          typeof block === 'string' ? block : block.params,
        ),
      ).join('\n'),
    ...page.buttons,
    ...page.links.map(({ label }) => label),
    page.name,
    page.from,
  ]
    .filter(Boolean)
    .join('\n');

/** A page as the app draws it. `look` tries an earlier version of a part. */
export function pageView(
  id: string,
  { store, made }: { store: Store; made: Made },
  look?: number,
): PageView {
  const page = store.page(id);
  if (!page) throw new Error('That page is gone.');
  const { looks, ...rest } = page;
  // Only the daemon needs these.
  delete rest.text;
  delete rest.replacedBy;
  const wanted = look === undefined ? undefined : store.version(look);
  const shown = { ...looks };
  if (
    wanted &&
    wanted.agentId === page.agentId &&
    wanted.kind === 'component' &&
    wanted.name in looks
  )
    shown[wanted.name] = wanted.id;
  return {
    ...rest,
    code: Object.fromEntries(
      Object.entries(shown).flatMap(([name, version]) => {
        const data = store.version(version)?.data;
        return data
          ? [[name, compile((JSON.parse(data) as MadeThing).code)]]
          : [];
      }),
    ),
    versions: Object.keys(looks).flatMap(component =>
      made
        .versions(page.agentId, 'component', component)
        .map(({ id: version, at }) => ({
          id: version,
          component,
          at,
          current: version === shown[component],
        })),
    ),
  };
}
