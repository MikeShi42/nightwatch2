import { startHarness, type Harness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';

async function ready() {
  const h = await startHarness();
  await h.setUpInbox();
  await h.connectCalendar();
  await h.api.finishSetup();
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
  h.model.script('Mailroom', ...script);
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
  const read = async (id = 'review') => {
    await ask(h, [{ call: 'read_event', args: { id } }], 'OK.');
    return h.model.turns.at(-1)?.seen ?? '';
  };
  const setGuests = (access: 'deny' | 'ask') =>
    h.api.setAccess({
      agentId: 'inbox',
      connection: 'calendar',
      actions: ['guests'],
      access,
    });
  await ask(
    h,
    [{ call: 'list_events', args: { from: '2026-12-31', to: '2026-12-31' } }],
    'You’re busy at 2.',
  );
  expect(h.model.turns.at(-1)?.seen).toContain(
    'Thu 2026-12-31, 14:00 to 15:00 | Design review',
  );
  expect(h.model.turns.at(-1)?.seen).not.toContain('sam@');

  const event = await read();
  expect(event).toContain('Thu 2026-12-31, 14:00 to 15:00 (in 3 days)');
  expect(event).toContain('The user: hasn’t answered this invite');
  expect(event).toContain('Sam <sam@fernhill.example>: going');
  h.calendar.block('Dentist', '2026-12-30T09:00', '2026-12-30T10:00');
  expect(await read('Dentist')).toContain('Nobody else is invited.');

  await setGuests('deny');
  const hidden = await read();
  expect(hidden).toContain('Bring the flow.');
  expect(hidden).toContain('switched off “See who is invited”');
  expect(hidden).not.toContain('sam@');
  expect(hidden).not.toContain('hasn’t answered');

  // Asking is only worth it when there is someone to see.
  await setGuests('ask');
  await read('Dentist');
  expect(await h.pending()).toHaveLength(0);
  expect(await read()).not.toContain('sam@');
  expect(await h.pending()).toHaveLength(1);
  await approve(h);
  await h.daemon.idle();
  expect(await read()).toContain('sam@');
});

test('a repeating event says when it began, not how long ago', async () => {
  await using h = await ready();
  h.calendar.block('Standup', '2026-03-02T09:00', '2026-03-02T09:15');
  Object.assign(h.calendar.events.at(-1) ?? {}, { repeats: true });
  await ask(h, [{ call: 'read_event', args: { id: 'Standup' } }], 'OK.');
  const seen = h.model.turns.at(-1)?.seen;
  expect(seen).toContain('first on Mon 2026-03-02, 09:00 to 09:15');
  expect(seen).not.toContain('days ago');
});

test('it sees which days have nothing on, on one line', async () => {
  await using h = await ready();
  // It ends on Sunday, so nothing is on again from Monday.
  h.calendar.block('Trip', '2027-01-02', '2027-01-04');
  Object.assign(h.calendar.events.at(-1) ?? {}, { allDay: true });
  const list = async (from: string, to: string) => {
    await ask(h, [{ call: 'list_events', args: { from, to } }], 'OK.');
    return h.model.turns.at(-1)?.seen ?? '';
  };
  const seen = await list('2026-12-28', '2027-01-05');
  expect(seen).toContain('Sat 2027-01-02 to Sun 2027-01-03, all day | Trip');
  expect(seen).toContain(
    'Nothing on: Mon 2026-12-28 to Wed 2026-12-30, Fri 2027-01-01, Mon 2027-01-04 to Tue 2027-01-05.',
  );
  expect(await list('2026-12-31', '2026-12-31')).not.toContain('Nothing on');
  expect(await list('2027-01-05', '2027-01-05')).toContain(
    'Nothing on: Tue 2027-01-05.',
  );
});

test('it finds an event by name, however far away', async () => {
  await using h = await ready();
  const search = async (words: string) => {
    await ask(h, [{ call: 'search_events', args: { words } }], 'OK.');
    return h.model.turns.at(-1)?.seen ?? '';
  };
  h.calendar.block('Launch review', '2027-02-10T10:00', '2027-02-10T11:00');
  h.calendar.block('Launch party', '2026-12-18T17:00', '2026-12-18T19:00');
  // The words can be in any order, and in any case.
  const found = await search('REVIEW launch');
  expect(found).toContain('Today is Mon 2026-12-28.');
  expect(found).toContain(
    'id Launch review | Wed 2027-02-10, 10:00 to 11:00 (in 44 days) | Launch review | Room 4',
  );
  expect(found).not.toContain('party');
  // What is coming up is first.
  const both = await search('launch');
  expect(both).toContain('(10 days ago) | Launch party');
  expect(both.indexOf('review')).toBeLessThan(both.indexOf('party'));
  expect(await search('offsite')).toContain(
    'No event from 2026-11-27 to 2027-12-28 has “offsite” in its name.',
  );
  const { entries } = await h.api.conversation({ agentId: 'inbox' });
  expect(JSON.stringify(entries)).toContain(
    'Searched the calendar for “offsite”',
  );
});

test('a search shows only the nearest times of a repeating event', async () => {
  await using h = await ready();
  for (let day = 21; day <= 31; day += 1) {
    h.calendar.block('Standup', `2026-12-${day}T09:00`, `2026-12-${day}T09:15`);
    Object.assign(h.calendar.events.at(-1) ?? {}, { repeats: true });
  }
  await ask(h, [{ call: 'search_events', args: { words: 'standup' } }], 'OK.');
  const seen = h.model.turns.at(-1)?.seen ?? '';
  expect(seen.match(/2026-12-\d\d, 09:00/g)).toEqual(
    ['28', '29', '30', '27'].map(day => `2026-12-${day}, 09:00`),
  );
  expect(seen).toContain('repeats');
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
