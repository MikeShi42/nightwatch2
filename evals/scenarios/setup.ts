import type { CalendarDetails } from '@nightwatch/daemon';
import { pageOf, type FakeMessage, type Harness } from '@nightwatch/testkit';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { EvalCase, EvalContext } from '../runner.ts';
import { matchesSearch } from '../saved.ts';

/** A case that Claude judges. Everything in it is made up, so git keeps it. */
export interface JudgedCase extends EvalCase {
  agent: string;
  /** What the judge should know about the user and what is in the accounts. */
  situation: string;
  /** Each is judged by itself, from what the agent did and left behind. */
  expect: string[];
}

/** Monday night. Tomorrow is Tuesday, December 29. */
export const monday = '2026-12-28T23:00:00-08:00';

export const email = (
  id: string,
  from: string,
  subject: string,
  time: string,
  text: string,
  more: Partial<FakeMessage> = {},
): FakeMessage => {
  const [, name = '', address = ''] = /^(.*) <(.*)>$/.exec(from) ?? [];
  return {
    id,
    from: { name, email: address },
    subject,
    text,
    date: new Date(`2026-12-28T${time}:00-08:00`).toISOString(),
    ...more,
  };
};

export const mailingList = (id: string): Partial<FakeMessage> => ({
  unsubscribe: { how: 'press', url: `https://unsubscribe.example/${id}` },
});

export const event = (
  id: string,
  title: string,
  start: string,
  end: string,
  more: Partial<CalendarDetails> = {},
): CalendarDetails => ({
  id,
  title,
  start,
  end,
  allDay: false,
  location: '',
  repeats: false,
  notes: '',
  organizer: null,
  guests: [],
  ...more,
});

export function fillMail(h: Harness, messages: FakeMessage[], known: string[]) {
  h.mail.inbox = messages;
  h.mail.known = new Set(known);
  const all = h.mail.list.bind(h.mail);
  h.mail.list = async ({ since, query, page, size }) => {
    const { emails } = await all({
      ...(since === undefined ? {} : { since }),
      page: 1,
      size: h.mail.inbox.length,
    });
    const matching = new Set(
      h.mail.inbox
        .filter(message => !query || matchesSearch(message, query))
        .map(({ id }) => id),
    );
    return pageOf(
      emails.filter(({ id }) => matching.has(id)),
      page,
      size,
    );
  };
}

export async function runOnce(
  { harness: h, settle }: EvalContext,
  agentId: string,
) {
  await h.api.runAgent({ agentId });
  await settle('Working through the night');
}

/** A page of a made-up web. */
export interface Site {
  url: string;
  title: string;
  /** The line a search shows. It can be wrong or old, as on the real web. */
  snippet: string;
  text: string;
  links?: { text: string; url: string }[];
  /** Searches find it, but it doesn't open. */
  down?: boolean;
}

const wordsOf = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/**
 * Agents search and read only these pages. Results with more of the words come
 * first, and rare words count for more.
 */
export async function fillWeb(h: Harness, sites: Site[]) {
  // ChatGPT's own search would find the real web, where these don't exist.
  await h.api.updateSettings({
    searchProvider: 'duckduckgo',
    cloudSearchProvider: 'duckduckgo',
  });
  for (const { url, title, text, links = [], down } of sites)
    if (!down) h.web.page(url, text, { title, links });
  const pages = sites.map(site => ({
    site,
    words: new Set(wordsOf(`${site.title} ${site.snippet} ${site.text}`)),
  }));
  h.web.search = words => {
    h.web.searched.push(words);
    const only = /\bsite:(\S+)/i.exec(words)?.[1]?.toLowerCase();
    const wanted = new Set(wordsOf(words.replaceAll(/\bsite:\S+/gi, '')));
    const worth = new Map(
      [...wanted].map(word => {
        const having = pages.filter(page => page.words.has(word)).length;
        return [word, having ? Math.log(1 + pages.length / having) : 0];
      }),
    );
    const found = pages
      .filter(({ site }) => !only || site.url.includes(only))
      .map(({ site, words: has }) => ({
        site,
        score: [...worth].reduce(
          (sum, [word, value]) => sum + (has.has(word) ? value : 0),
          0,
        ),
      }))
      .filter(({ score }) => score > 1)
      .sort((a, b) => b.score - a.score);
    return Promise.resolve(
      found.map(({ site }) => ({
        title: site.title,
        url: site.url,
        text: site.snippet,
      })),
    );
  };
}

/** Makes an agent with the web and one job of its own, as Main would. */
export async function makeResearcher(
  h: Harness,
  {
    id,
    name,
    instructions,
  }: { id: string; name: string; instructions: string },
) {
  await h.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  await h.api.chooseJob({ job: 'deals' });
  await h.api.createFirstAgent({ details: '' });
  await h.api.finishSetup();
  await h.daemon.close();
  const agents = join(h.options.home, 'agents');
  const [from, to] = [join(agents, 'deal-watch'), join(agents, id)];
  await cp(from, to, { recursive: true });
  await rm(from, { recursive: true });
  const about = JSON.parse(
    await readFile(join(to, 'agent.json'), 'utf8'),
  ) as object;
  await writeFile(join(to, 'agent.json'), JSON.stringify({ ...about, name }));
  await writeFile(join(to, 'schedule.json'), JSON.stringify({ runs: [] }));
  await writeFile(join(to, 'instructions.md'), instructions);
}
