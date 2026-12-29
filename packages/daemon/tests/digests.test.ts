import { startHarness, type Harness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';

async function away(...said: string[]) {
  const h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  for (const text of said) await runs(h, text);
  return h;
}
/** Runs as something nobody is watching, such as from another program. */
async function runs(h: Harness, text: string) {
  h.model.script('Mailroom', text);
  await h.daemon.outside.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
}
const chat = (h: Harness) => h.api.conversation({ agentId: 'inbox' });
const digests = async (h: Harness) => (await chat(h)).digests;

test('unread updates get one summary, made again from all of them', async () => {
  await using h = await away('The bill is **$84**. Due Friday.');
  // One update is just a message.
  expect(await digests(h)).toMatchObject([{ summary: null }]);
  h.model.script('a summary', 'The bill is $84, and Priya moved to Thursday.');
  await runs(h, 'Priya moved to Thursday.');
  h.model.script('a summary', 'The $84 bill is paid.');
  await runs(h, 'The bill is paid.');
  const [digest, ...others] = await digests(h);
  expect(others).toEqual([]);
  expect(digest).toMatchObject({
    read: false,
    summary: 'The $84 bill is paid.',
    updates: [
      { title: 'The bill is $84.' },
      { title: 'Priya moved to Thursday.' },
      { title: 'The bill is paid.' },
    ],
  });
  const last = h.model.turns.at(-1)?.seen ?? '';
  for (const each of ['$84', 'Priya moved', 'is paid'])
    expect(last).toContain(each);
  expect(last).not.toContain('and Priya');
  // What it took counts as the agent's.
  const { agents } = await h.api.usage({ days: 1 });
  expect(agents.map(({ id }) => id)).toEqual(['inbox']);
});

test('what was read stays, and the next update starts anew', async () => {
  await using h = await away('One.', 'Two.');
  await h.api.read({ agentId: 'inbox' });
  const before = await digests(h);
  await runs(h, 'Three.');
  const after = await digests(h);
  expect(after).toHaveLength(2);
  expect(after[0]).toEqual(before[0]);
  expect(after[1]).toMatchObject({
    read: false,
    updates: [{ title: 'Three.' }],
  });
  // It is still the same after a restart.
  await h.restart();
  expect(await digests(h)).toEqual(after);
});

test('a summary with a number nobody said is not shown', async () => {
  await using h = await away('The bill is $1,184.');
  h.model.script('a summary', 'The bill is $1,814.');
  await runs(h, 'Nothing new.');
  const [digest] = await digests(h);
  expect(digest).toMatchObject({ summary: null, summarizing: false });
  await h.api.read({ agentId: 'inbox' });
  const ask = { agentId: 'inbox', digestId: digest?.id ?? '' };
  h.model.script('a summary', 'The bill is $9.');
  await expect(h.api.summarize(ask)).rejects.toThrow('didn’t match');
  h.model.script('a summary', 'The bill is $1184.');
  await h.api.summarize(ask);
  expect(await digests(h)).toMatchObject([{ summary: 'The bill is $1184.' }]);
});

test('a summary doesn’t appear under the eyes of someone reading', async () => {
  await using h = await away('One.');
  h.model.script('Mailroom', 'Two.');
  h.model.script('a summary', async () => {
    await h.api.read({ agentId: 'inbox' });
    return 'Both.';
  });
  await h.daemon.outside.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  expect(await digests(h)).toMatchObject([{ read: true, summary: null }]);
});

test('a run the user starts is shown in full, and a failed one is no update', async () => {
  await using h = await away('One.');
  h.model.script('Mailroom', 'Two.');
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  expect((await digests(h)).map(({ updates }) => updates.length)).toEqual([
    1, 1,
  ]);
  const paused = h.model.pause();
  await h.daemon.outside.runAgent({ agentId: 'inbox' });
  await paused.reached;
  await h.api.stop({ agentId: 'inbox' });
  paused.open();
  await h.daemon.idle();
  expect((await digests(h)).map(({ updates }) => updates.length)).toEqual([
    1, 1,
  ]);
});

test('of a report made twice, only the newest is shown', async () => {
  await using h = await away();
  const page = (headline: string) => ({
    call: 'show_page',
    args: {
      name: 'December report',
      headline,
      parts: [{ component: 'Text', params: { text: headline } }],
    },
  });
  for (const headline of ['Spent $10', 'Spent $20']) {
    h.model.script('Mailroom', [page(headline)], `${headline}.`);
    await h.daemon.outside.runAgent({ agentId: 'inbox' });
    await h.daemon.idle();
  }
  const pages = (await chat(h)).entries.flatMap(entry =>
    entry.kind === 'page' ? [entry.pageId] : [],
  );
  expect(pages).toHaveLength(1);
  const view = await h.api.page({ pageId: pages[0] ?? '' });
  expect(view.title).toBe('Spent $20');
});
