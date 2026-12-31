import { startHarness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';

async function ready() {
  const h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  await h.daemon.idle();
  return h;
}

test('finds what the user and agents said, newest first, in every chat', async () => {
  await using h = await ready();
  h.model.script('Mailroom', 'The **Fence quote** came to $1,180.');
  await h.api.send({ agentId: 'inbox', text: 'Any news?' });
  await h.daemon.idle();
  h.clock.advance(60_000);
  h.model.script('Main', 'I’ll keep an eye out.');
  await h.api.send({ agentId: 'main', text: 'Tell me about the fence quote' });
  await h.daemon.idle();

  const found = await h.api.searchConversations({ text: 'FENCE quote' });
  expect(found.map(({ agentId, from }) => [agentId, from])).toEqual(
    expect.arrayContaining([
      ['main', 'user'],
      ['inbox', 'agent'],
    ]),
  );
  expect(found).toHaveLength(2);
  expect(found.map(({ at }) => at)).toEqual(
    found.map(({ at }) => at).sort((a, b) => b - a),
  );
  // Read as it is shown, without the Markdown.
  const inbox = found.find(({ agentId }) => agentId === 'inbox');
  expect(inbox).toMatchObject({
    before: 'The ',
    match: 'Fence quote',
    after: ' came to $1,180.',
  });
  // It points at the message itself.
  const { entries } = await h.api.conversation({ agentId: 'inbox' });
  expect(entries.find(({ id }) => id === inbox?.entryId)?.kind).toBe('agent');
});

test('words can be apart, and symbols are only symbols', async () => {
  await using h = await ready();
  h.model.script('Mailroom', 'The plumber sent an invoice for $84 (paid).');
  await h.api.send({ agentId: 'inbox', text: 'Hi' });
  await h.daemon.idle();
  const matches = async (text: string) =>
    (await h.api.searchConversations({ text })).map(({ match }) => match);
  expect(await matches('invoice plumber')).toEqual(['invoice']);
  expect(await matches('$84 (paid)')).toEqual(['$84 (paid)']);
  expect(await matches('.*')).toEqual([]);
  expect(await matches('invoice roofer')).toEqual([]);
  expect(await matches('   ')).toEqual([]);
});

test('archived agents are left out', async () => {
  await using h = await ready();
  const { agentId } = await h.api.createAgent({ job: 'watch the bike' });
  h.model.script('Watch the bike', 'The bicycle is $900.');
  await h.api.send({ agentId, text: 'Hi' });
  await h.daemon.idle();
  expect(await h.api.searchConversations({ text: 'bicycle' })).toHaveLength(1);
  await h.api.archiveAgent({ agentId });
  expect(await h.api.searchConversations({ text: 'bicycle' })).toEqual([]);
});

test('finds reports by their title and by what they say', async () => {
  await using h = await ready();
  h.model.script(
    'Mailroom',
    [
      {
        call: 'build_component',
        args: {
          name: 'MonthReport',
          about: 'Spending by kind',
          inputs: [
            {
              name: 'rows',
              kind: 'rows',
              columns: [{ name: 'name', kind: 'text' }],
            },
          ],
          code: 'function MonthReport({ rows }) { return <div><p>Spent by kind</p>{rows.map(r => <p key={r.name}>{r.name}</p>)}</div>; }',
          example: { rows: [{ name: 'Dining' }] },
        },
      },
    ],
    [
      {
        call: 'show_page',
        args: {
          name: 'December report',
          headline: 'You’re $96 ahead',
          summary: 'Through December 26.',
          parts: [
            {
              component: 'MonthReport',
              params: { rows: [{ name: 'Dining' }] },
            },
            'Four delivery orders.',
          ],
        },
      },
    ],
    'Done.',
  );
  await h.api.send({ agentId: 'inbox', text: 'How was it?' });
  await h.daemon.idle();
  const find = (text: string) => h.api.searchConversations({ text });

  const [byTitle, ...more] = await find('$96 ahead');
  expect(more).toEqual([]);
  expect(byTitle).toMatchObject({
    agentId: 'inbox',
    from: 'report',
    title: 'You’re $96 ahead',
    match: '$96 ahead',
  });
  expect(byTitle?.after).toMatch(/^ · Through December 26\. · Spent by kind/);
  const { entries } = await h.api.conversation({ agentId: 'inbox' });
  const entry = entries.find(({ id }) => id === byTitle?.entryId);
  expect(entry?.kind).toBe('page');

  expect(await find('delivery orders')).toHaveLength(1);
  expect(await find('dining')).toHaveLength(1);
  // The words its own component adds count too, but not how it is built.
  expect(await find('spent by kind')).toHaveLength(1);
  expect(await find('MonthReport')).toEqual([]);

  // The text kept for searching is no part of the page the app draws.
  if (entry?.kind !== 'page') throw new Error('No page');
  const { pageId } = entry;
  const view = await h.api.page({ pageId });
  expect(view).not.toHaveProperty('text');

  // Without that text, as in older reports, what fills the parts is searched.
  await h.api.useLook({ pageId, look: view.versions[0]?.id ?? 0 });
  expect(await find('spent by kind')).toEqual([]);
  expect(await find('dining')).toHaveLength(1);
});
