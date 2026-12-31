import { startHarness, type Harness } from '@nightwatch/testkit';
import { expect, test, vi } from 'vitest';

type Script = Parameters<Harness['model']['script']>[1];

async function ready() {
  const h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  await h.daemon.idle();
  return h;
}
const run = async (h: Harness, ...script: Script[]) => {
  h.model.script('Mailroom', ...script);
  await h.api.send({ agentId: 'inbox', text: 'Go on' });
  return h.pending();
};
const seen = (h: Harness) => h.model.turns.at(-1)?.seen ?? '';
const long = (words: string, times = 12) => `${words} `.repeat(times).trim();

test('what an agent says about an approval is kept whole', async () => {
  await using h = await ready();
  const title = long('Reply to Priya about moving the review.', 4);
  const reason = long('She asked twice and needs to book the room.');
  const [reply, archive] = await run(
    h,
    [
      {
        call: 'reply_email',
        args: {
          replies: [{ id: '1', body: 'Thursday works.' }],
          title,
          reason,
        },
      },
      { call: 'archive_email', args: { ids: ['2'], reason } },
    ],
    'OK.',
  );
  expect(reply).toMatchObject({ title, reason });
  expect(archive).toMatchObject({ reason });
});

test('a long email can be read to its end', async () => {
  await using h = await ready();
  const email = h.mail.inbox.find(({ id }) => id === '1');
  if (!email) throw new Error('Missing email');
  email.text = `${long('A line of it.', 1000)} The code is 7391.`;
  await run(h, [{ call: 'read_email', args: { ids: ['1'] } }], 'OK.');
  expect(seen(h)).toContain('part 1 of 3');
  expect(seen(h)).not.toContain('7391');
  await run(h, [{ call: 'read_email', args: { ids: ['1'], part: 3 } }], 'OK.');
  expect(seen(h)).toContain('The code is 7391.');
});

test('a search that finds a lot says so, and goes on', async () => {
  await using h = await ready();
  const [first] = h.mail.inbox;
  if (!first) throw new Error('Missing email');
  h.mail.inbox = Array.from({ length: 30 }, (_, n) => ({
    ...first,
    id: `r${n}`,
    subject: `Receipt ${n}`,
  }));
  const search = (page?: number) => ({
    call: 'search_email',
    args: { words: 'receipt', ...(page ? { page } : {}) },
  });
  await run(h, [search()], 'OK.');
  expect(seen(h)).toContain('There is more. Call search_email with page 2.');
  await run(h, [search(2)], 'OK.');
  expect(seen(h)).toContain('Receipt 29');
});

test('new email is asked for one page at a time, from code too', async () => {
  await using h = await ready();
  const [first] = h.mail.inbox;
  if (!first) throw new Error('Missing email');
  h.mail.inbox = Array.from({ length: 60 }, (_, n) => ({
    ...first,
    id: `n${n}`,
    subject: `Note ${n}`,
  }));
  const list = vi.spyOn(h.mail, 'list');
  const code = 'return await tools.list_new_email({ page: 3 });';
  await run(h, [{ call: 'run_code', args: { code } }], 'OK.');
  expect(list.mock.calls).toMatchObject([[{ page: 3, size: 25 }]]);
  expect(seen(h)).toContain('Note 59');
  expect(seen(h)).toContain('No more.');
});

test('a long list is advised against, and still shown', async () => {
  await using h = await ready();
  const items = await run(
    h,
    Array.from({ length: 8 }, (_, n) => ({
      call: 'tell_user',
      args: {
        title: `Bill ${n} is due`,
        reason: 'Friday',
        topic: `bill-${n}`,
        facts: Array.from({ length: 10 }, (__, at) => ({
          name: `Part ${at}`,
          value: `$${at}`,
        })),
      },
    })),
    'OK.',
  );
  expect(items).toHaveLength(8);
  expect(items[0]?.rows).toHaveLength(10);
  expect(seen(h)).toContain('It’s on the list. You have 8 things there now');
});

test('an agent can have a long name', async () => {
  await using h = await ready();
  const name = 'Spring trip to Shanghai, Shenzhen and Hong Kong';
  await h.api.updateAgent({ agentId: 'inbox', name });
  expect(h.api.state().agents.find(({ id }) => id === 'inbox')).toMatchObject({
    name,
  });
  await h.restart();
  expect(h.api.state().agents.find(({ id }) => id === 'inbox')).toMatchObject({
    name,
  });
});

test('a summary covers the end of a long update, and isn’t cut', async () => {
  await using h = await ready();
  const outside = async (text: string) => {
    h.model.script('Mailroom', text);
    await h.daemon.outside.runAgent({ agentId: 'inbox' });
    await h.daemon.idle();
  };
  await outside(`${long('Nothing here.', 200)} The bill is $84.`);
  const summary = long('The bill is $84 and it is due on Friday.', 20);
  h.model.script('a summary', summary);
  await outside('Priya wrote.');
  expect(seen(h)).toContain('The bill is $84.');
  const { digests } = await h.api.conversation({ agentId: 'inbox' });
  expect(digests.at(-1)).toMatchObject({ summary });
});

test('an agent that asks is told there is no answer yet', async () => {
  await using h = await ready();
  const ask = (more: object) => ({
    call: 'ask_user',
    args: { title: 'Which plumber?', reason: 'Two are free.', ...more },
  });
  const unanswered =
    'It’s on the list. The user hasn’t answered yet, so don’t pick for them.';
  await run(
    h,
    [ask({ topic: 'plumber', answers: [{ name: 'Ana' }, { name: 'Bo' }] })],
    'OK.',
  );
  expect(seen(h)).toContain(unanswered);
  await run(
    h,
    [ask({ topic: 'day', fields: [{ label: 'Day', type: 'text' }] })],
    'OK.',
  );
  expect(seen(h)).toContain(unanswered);
  // Nothing is on the list to answer.
  await run(h, [ask({ topic: 'neither' })], 'OK.');
  expect(seen(h)).toContain('Not added');
  expect(seen(h)).not.toContain(unanswered);
});
