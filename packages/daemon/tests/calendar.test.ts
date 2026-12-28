import { startHarness, type Harness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';

async function ready() {
  const h = await startHarness();
  await h.setUpInbox();
  await h.connectCalendar();
  await h.api.finishSetup({ outcome: 'wait' });
  await h.daemon.idle();
  // New connections start off for agents that already exist.
  await h.api.switchConnection({
    agentId: 'inbox',
    connection: 'calendar',
    on: true,
  });
  return h;
}
const ask = async (
  h: Harness,
  ...script: Parameters<Harness['model']['script']>[1][]
) => {
  h.model.script('Inbox', ...script);
  await h.api.send({ agentId: 'inbox', text: 'Go on' });
  return h.pending();
};
const approve = async (h: Harness) => {
  for (const { id, items } of await h.pending())
    await h.api.approve({
      heldId: id,
      include: items.map(({ key }) => key),
      edits: {},
    });
};

test('a new connection stays off for an agent until the user turns it on', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  await h.connectCalendar();
  const { connections } = await h.api.permissions({ agentId: 'inbox' });
  expect(connections.find(({ id }) => id === 'calendar')).toMatchObject({
    name: 'Google Calendar',
    on: false,
  });
});

test('it sees events, and guests only when that is allowed', async () => {
  await using h = await ready();
  const look = [
    { call: 'list_events', args: { from: '2026-12-31', to: '2026-12-31' } },
  ];
  await ask(h, look, 'You’re busy at 2.');
  expect(h.model.turns.at(-1)?.seen).toContain('2026-12-31T14:00');
  expect(h.model.turns.at(-1)?.seen).not.toContain('sam@');
  expect(h.model.turns.at(-1)?.tools).toContain('see_guests');
  await h.api.setAccess({
    agentId: 'inbox',
    connection: 'calendar',
    actions: ['guests'],
    access: 'deny',
  });
  await ask(h, 'OK.');
  expect(h.model.turns.at(-1)?.tools).not.toContain('see_guests');
});

test('moving an event shows both times and waits', async () => {
  await using h = await ready();
  h.calendar.block('School pickup', '2026-12-31T15:00', '2026-12-31T15:30');
  const [held] = await ask(
    h,
    [
      {
        call: 'move_event',
        args: {
          id: 'review',
          start: '2026-12-31T16:00',
          end: '2026-12-31T17:00',
        },
      },
    ],
    'Asked.',
  );
  expect(held?.title).toBe('Move Design review');
  expect(held?.items[0]?.body).toMatch(/4:00.PM[^]*Was[^]*2:00.PM/);
  expect(held?.items[0]?.detail).toBe('Google tells the other guest.');
  expect(held?.event?.nearby).toEqual([
    { title: 'School pickup', start: '2026-12-31T15:00' },
  ]);
  expect(h.calendar.events[0]?.start).toBe('2026-12-31T14:00');
  await approve(h);
  expect(h.calendar.events[0]?.start).toBe('2026-12-31T16:00');
});

test('invites are answered one yes at a time, or for someone always', async () => {
  await using h = await ready();
  const answer = [
    {
      call: 'answer_invites',
      args: { answers: [{ id: 'review', answer: 'yes' }] },
    },
  ];
  const [held] = await ask(h, answer, 'Asked.');
  await approve(h);
  expect(h.calendar.answered).toEqual([{ id: 'review', answer: 'yes' }]);
  await h.api.answerNext({ heldId: held?.id ?? '', choice: 'people' });
  expect(await ask(h, answer, 'Done.')).toEqual([]);
  expect(h.calendar.answered).toHaveLength(2);
});

test('an event with guests is an invite, which starts out denied', async () => {
  await using h = await ready();
  const event = {
    title: 'Coffee',
    start: '2027-01-04T10:00',
    end: '2027-01-04T10:30',
  };
  const add = (more = {}) => [
    { call: 'add_event', args: { ...event, ...more } },
  ];
  expect(
    await ask(h, add({ guests: ['lena@home.example'] }), 'Can’t.'),
  ).toEqual([]);
  expect(h.model.turns.at(-1)?.seen).toContain('Not allowed');
  expect(await ask(h, add(), 'Asked.')).toMatchObject([
    { title: 'Add Coffee' },
  ]);
  await approve(h);
  expect(h.calendar.added).toMatchObject([{ ...event, guests: [] }]);
});

test('“Another time” is a no that says what would help', async () => {
  await using h = await ready();
  const move = {
    call: 'move_event',
    args: { id: 'review', start: '2026-12-31T16:00', end: '2026-12-31T17:00' },
  };
  const [held] = await ask(h, [move], 'Asked.');
  await h.api.decline({ heldId: held?.id ?? '', answer: 'Another time' });
  h.clock.advance(31_000);
  await h.daemon.idle();
  expect(h.model.turns.at(-1)?.seen).toContain('Another time');
  expect(h.calendar.events[0]?.start).toBe('2026-12-31T14:00');
});
