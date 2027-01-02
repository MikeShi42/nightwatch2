import { startHarness, type Harness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';

const reply = {
  call: 'reply_email',
  args: {
    replies: [{ id: '1', body: 'Thursday at 2:00 works for me.' }],
    title: 'Reply to Priya about Thursday',
    reason: 'You’re free at 2:00',
  },
};
const ask = {
  call: 'ask_user',
  args: {
    title: 'Pick a hotel',
    reason: 'Held until Sunday',
    topic: 'hotel',
    answers: [{ name: 'Hotel Alma' }, { name: 'Casa Verde' }],
  },
};
const rent = {
  call: 'remind_user',
  args: { title: 'Pay rent', reason: 'Due January 5', topic: 'rent' },
};
type Script = Parameters<Harness['model']['script']>[1];

async function withItems() {
  const h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  h.model.script('Mailroom', [reply, ask, rent], 'Three things.');
  await h.api.runAgent({ agentId: 'inbox' });
  const open = await h.pending();
  const id = (title: string) =>
    open.find(held => held.title.startsWith(title))?.id ?? '';
  return Object.assign(h, {
    id,
    order: [id('Reply'), id('Pick'), id('Pay')],
  });
}
const plan = (...items: Record<string, string | number>[]): Script => [
  { call: 'plan_items', args: { items } },
];
async function say(
  h: Awaited<ReturnType<typeof withItems>>,
  text: string,
  ...script: Script[]
) {
  h.model.script('Main', ...script, 'Press Do when it looks right.');
  await h.api.send({ agentId: 'main', text, items: h.order });
  return h.pending();
}
const seen = (h: Harness) => h.model.turns.at(-1)?.seen ?? '';

test('one message answers several items, once the user confirms', async () => {
  await using h = await withItems();
  const open = await say(
    h,
    'One yes, two Casa Verde, three done',
    plan(
      { number: 1, words: 'yes', does: 'yes' },
      { number: 2, words: 'Casa Verde', does: 'answer', answer: 'casa verde' },
      { number: 3, words: 'done', does: 'yes' },
    ),
  );
  expect(
    open.toSorted((a, b) => h.order.indexOf(a.id) - h.order.indexOf(b.id)),
  ).toMatchObject([
    { plan: { says: 'Send reply' } },
    { plan: { says: 'Casa Verde' } },
    { plan: { says: 'Mark done' } },
  ]);
  expect(h.mail.sent).toEqual([]);

  await h.api.doPlans({ heldIds: h.order });
  expect(await h.pending()).toEqual([]);
  expect(h.mail.sent.map(({ body }) => body)).toEqual([
    'Thursday at 2:00 works for me.',
  ]);
  const { entries } = await h.api.conversation({ agentId: 'inbox' });
  expect(entries.findLast(({ kind }) => kind === 'user')).toMatchObject({
    text: 'Pick a hotel: Casa Verde.',
  });
});

test('a changed message is shown in full before it is sent', async () => {
  await using h = await withItems();
  await say(
    h,
    '1 say 4 works better',
    plan({
      number: 1,
      words: 'say 4 works better',
      does: 'yes',
      message: 'Could we do 4:00?',
    }),
  );
  const held = (await h.pending()).find(({ id }) => id === h.order[0]);
  expect(Object.values(held?.plan?.reply ?? {})).toContainEqual({
    '1': 'Could we do 4:00?',
  });
  await h.api.doPlans({ heldIds: [h.order[0] ?? ''] });
  expect(h.mail.sent.map(({ body }) => body)).toEqual(['Could we do 4:00?']);
});

test('what isn’t clear is asked, and doing the rest leaves it open', async () => {
  await using h = await withItems();
  await say(
    h,
    'hotel yes, rent is paid',
    plan(
      { number: 2, words: 'yes', does: 'yes' },
      { number: 3, words: 'paid', does: 'yes' },
      { number: 9, words: 'x', does: 'yes' },
    ),
  );
  expect(seen(h)).toContain('2: not added. It asks for an answer.');
  expect(seen(h)).toContain('9: there is no open item with this number.');
  await say(
    h,
    'hotel yes',
    plan({
      number: 2,
      words: 'yes',
      does: 'unclear',
      question: 'Which one, Hotel Alma or Casa Verde?',
    }),
  );
  await h.api.doPlans({ heldIds: h.order });
  expect((await h.pending()).map(({ title }) => title).toSorted()).toEqual([
    'Pick a hotel',
    'Reply to Priya about Thursday',
  ]);
});

test('numbers mean what the user saw, and are theirs alone to use', async () => {
  await using h = await withItems();
  await h.api.decline({ heldId: h.order[0] ?? '' });
  await say(h, 'What is open?', [{ call: 'see_items' }]);
  expect(seen(h)).toMatch(/"2\. Pick a hotel[^]*n3\. Pay rent/);
  // A scheduled run is not the user talking.
  h.model.script(
    'Mailroom',
    plan({ number: 1, words: 'yes', does: 'yes' }),
    'OK.',
  );
  await h.api.runAgent({ agentId: 'inbox' });
  expect((await h.pending()).every(held => !held.plan)).toBe(true);
  expect(seen(h)).toContain('the user didn’t ask for this');
});

test('words that fit no button go to the agent the item is from', async () => {
  await using h = await withItems();
  await say(
    h,
    'two find something cheaper',
    plan({ number: 2, words: 'find something cheaper', does: 'pass_on' }),
  );
  h.model.script('Mailroom', 'Casa Rosa is $120.');
  await h.api.doPlans({ heldIds: h.order });
  await h.daemon.idle();
  const held = h.api.state().held.find(({ id }) => id === h.order[1]);
  expect(held).toMatchObject({ status: 'done', result: 'Casa Rosa is $120.' });
});

test('an item can wait until tomorrow morning', async () => {
  await using h = await withItems();
  const heldId = h.id('Pay');
  await h.api.putOff({ heldId });
  const later = () => h.api.state().held.find(({ id }) => id === heldId)?.later;
  expect(new Date(later() ?? 0).getHours()).toBe(8);
  h.clock.advance((later() ?? 0) - h.clock.now() + 60_000);
  await h.daemon.idle();
  expect(later()).toBeUndefined();
});

test('an agent starts from what it has open, and says why it cleared one', async () => {
  await using h = await withItems();
  h.model.script(
    'Mailroom',
    [
      {
        call: 'clear_item',
        args: { topic: 'hotel', why: 'You booked one yesterday' },
      },
    ],
    'Cleared one.',
  );
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  const brief = h.model.turns.findLast(turn =>
    turn.seen.includes('You already have these on their list.'),
  );
  expect(brief?.seen).toContain('Pick a hotel (Held until Sunday)');
  const heldId = h.id('Pick');
  const held = () => h.api.state().held.find(({ id }) => id === heldId);
  expect(held()).toMatchObject({
    status: 'cleared',
    cleared: { why: 'You booked one yesterday', seen: false },
  });
  await h.api.restoreItem({ heldId });
  expect(held()).toMatchObject({ status: 'pending' });
  expect(held()?.cleared).toBeUndefined();
});
