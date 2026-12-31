import { startHarness, type Harness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';

const MINUTE = 60_000;

/** Setup finished on Monday morning, with the user still at the Mac. */
async function evening() {
  const h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  await h.daemon.idle();
  return h;
}

/** Lets time pass the way it does: minute by minute, with work in between. */
async function pass(h: Harness, until: string) {
  const end = new Date(until).getTime();
  while (h.clock.now() < end) {
    h.clock.advance(Math.min(MINUTE, end - h.clock.now()));
    await h.daemon.idle();
  }
}

const nightWork = [
  [{ call: 'list_new_email' }],
  [{ call: 'archive_email', args: { ids: ['2', '3'] } }],
  'Went through 3 emails.',
];

test('the night’s work runs once, and Main brings a list', async () => {
  await using h = await evening();
  h.system.idle = 3600;
  h.model.script('Mailroom', ...nightWork);
  h.model.script(
    'Main',
    [{ call: 'see_agents' }],
    [
      {
        call: 'publish_list',
        args: {
          summary: 'Mailroom went through 3 emails.',
          needs_you: ['archive-email'],
        },
      },
    ],
    'OK.',
  );
  await pass(h, '2026-12-28T21:59:00-08:00');
  expect(h.model.turns).toEqual([]);
  await pass(h, '2026-12-29T07:00:00-08:00');
  const state = h.api.state();
  expect(state.list).toMatchObject({
    summary: 'Mailroom went through 3 emails.',
    topics: ['archive-email'],
  });
  expect(state.lastNight?.ran).toBe(true);
  expect(state.missed).toBeNull();
  expect(
    h.model.turns.filter(t => t.system.includes('You are Mailroom,')),
  ).toHaveLength(3);
});

test('overnight work retries after a cooldown even if Nightwatch restarts', async () => {
  await using h = await evening();
  h.system.idle = 3600;
  const limitReached = () => {
    throw new Error('The usage limit has been reached');
  };
  h.model.script('Mailroom', limitReached, limitReached, ...nightWork);
  await pass(h, '2026-12-28T22:01:00-08:00');
  expect(h.model.heard('Mailroom')).toHaveLength(2);
  await h.restart();
  await pass(h, '2026-12-28T22:15:00-08:00');
  expect(h.model.heard('Mailroom')).toHaveLength(2);
  expect(h.system.awake).toBe(1);
  await pass(h, '2026-12-28T22:16:00-08:00');
  expect(await h.pending()).toHaveLength(1);
  await pass(h, '2026-12-29T06:01:00-08:00');
  expect(h.model.heard('Mailroom')).toHaveLength(5);
  expect(h.api.state().missed).toBeNull();
});

test('overnight work stops after five attempts even with time left', async () => {
  await using h = await evening();
  h.system.idle = 3600;
  const limitReached = () => {
    throw new Error('The usage limit has been reached');
  };
  h.model.script('Mailroom', ...Array.from({ length: 5 }, () => limitReached));
  await pass(h, '2026-12-28T23:46:00-08:00');
  expect(h.model.heard('Mailroom')).toHaveLength(5);
  await pass(h, '2026-12-29T06:01:00-08:00');
  expect(h.model.heard('Mailroom')).toHaveLength(5);
  expect(h.api.state().missed).not.toBeNull();
});

test('it waits until the Mac is idle and plugged in', async () => {
  await using h = await evening();
  await pass(h, '2026-12-28T23:00:00-08:00');
  h.system.idle = 3600;
  h.system.plugged = false;
  await pass(h, '2026-12-28T23:30:00-08:00');
  expect(h.model.turns).toEqual([]);
  h.system.plugged = true;
  await pass(h, '2026-12-28T23:32:00-08:00');
  expect(h.model.turns).not.toEqual([]);
});

test('after a night asleep it says when and why, and can run then', async () => {
  await using h = await evening();
  h.system.sleeps = [
    {
      start: Date.parse('2026-12-28T23:04:00-08:00'),
      end: Date.parse('2026-12-29T07:42:00-08:00'),
      lidClosed: true,
    },
  ];
  await pass(h, '2026-12-28T23:04:00-08:00');
  h.clock.sleepUntil('2026-12-29T07:42:00-08:00');
  await pass(h, '2026-12-29T07:44:00-08:00');
  expect(h.api.state().missed).toMatchObject({
    reason:
      'Your Mac was asleep from 11:04 pm to 7:42 am, with the lid closed.',
    tasks: [{ title: 'Sort new email and draft replies' }],
    answer: 'open',
  });
  expect(h.api.state().lastNight).toEqual({ ran: false, tokens: 0 });
  h.model.script('Mailroom', ...nightWork);
  await h.api.answerMissedNight({ answer: 'run' });
  expect(await h.pending()).toHaveLength(1);
  expect(h.api.state().missed).toBeNull();
  // Main said nothing useful, so the list was made without it.
  expect(h.api.state().list?.topics).toEqual(['archive-email']);
});

test('only the work for a meeting today can be made up', async () => {
  await using h = await evening();
  await h.connectCalendar();
  h.calendar.block('Northwind', '2026-12-29T09:30', '2026-12-29T10:00');
  const { agentId } = await h.api.createAgent({ job: 'brief me' });
  await h.api.switchConnection({ agentId, connection: 'calendar', on: true });
  await h.api.addTime({
    agentId,
    time: {
      kind: 'nightly',
      from: '22:00',
      before: '06:00',
      task: 'Prepare for today’s meetings',
    },
  });
  h.clock.sleepUntil('2026-12-29T07:42:00-08:00');
  await pass(h, '2026-12-29T07:44:00-08:00');
  expect(h.api.state().missed?.tasks).toMatchObject([
    { agentId, detail: 'Northwind is at 9:30 am', soon: true },
    { agentId: 'inbox', soon: false },
  ]);
  await h.api.answerMissedNight({ answer: 'run', only: agentId });
  await h.daemon.idle();
  const ran = h.model.turns.map(({ system }) => system);
  expect(ran.some(text => text.includes('You are Brief me'))).toBe(true);
  expect(ran.some(text => text.includes('You are Mailroom,'))).toBe(false);
});

test('an agent has something to read until its chat is opened', async () => {
  await using h = await evening();
  const unread = () =>
    h.api.state().agents.find(({ id }) => id === 'inbox')?.unread;
  expect(unread()).toBe(false);
  await h.api.send({ agentId: 'inbox', text: 'Anything from Priya?' });
  expect(unread()).toBe(false);
  await h.daemon.idle();
  expect(unread()).toBe(true);
  await h.api.read({ agentId: 'inbox' });
  expect(unread()).toBe(false);

  // What is on Main's list is there to read already, until that is folded.
  h.system.idle = 3600;
  h.model.script('Mailroom', ...nightWork);
  await pass(h, '2026-12-29T07:00:00-08:00');
  expect(await h.pending()).toHaveLength(1);
  expect(unread()).toBe(false);
  h.clock.advance(MINUTE);
  await h.api.send({ agentId: 'main', text: 'What’s on Thursday?' });
  await h.daemon.idle();
  expect(unread()).toBe(true);
});

test('a night that started before setup was never missed', async () => {
  await using h = await startHarness({ start: '2026-12-29T01:00:00-08:00' });
  await h.setUpInbox();
  await h.api.finishSetup();
  await pass(h, '2026-12-29T06:30:00-08:00');
  expect(h.api.state().missed).toBeNull();
});

test('a night cut off by a restart is picked up again', async () => {
  await using h = await evening();
  h.system.idle = 3600;
  const paused = h.model.pause();
  h.clock.advanceTo('2026-12-28T22:01:00-08:00');
  await paused.reached;
  const restarted = h.restart();
  paused.open();
  await restarted;
  h.model.script('Mailroom', ...nightWork);
  await pass(h, '2026-12-28T22:10:00-08:00');
  expect(await h.pending()).toHaveLength(1);
});

test('the Mac is kept awake only while there is work', async () => {
  await using h = await evening();
  expect(h.system.awake).toBe(0);
  await pass(h, '2026-12-28T22:05:00-08:00');
  expect(h.system.awake).toBe(1);
  h.system.idle = 3600;
  await pass(h, '2026-12-28T22:10:00-08:00');
  expect(h.system.awake).toBe(0);
});

test('a night when Gmail didn’t answer is not counted as done', async () => {
  await using h = await evening();
  await pass(h, '2026-12-29T05:39:00-08:00');
  h.system.idle = 3600;
  h.mail.offline = true;
  h.model.script(
    'Mailroom',
    [{ call: 'list_new_email' }],
    'All done!',
    [{ call: 'list_new_email' }],
    'All done!',
    [{ call: 'list_new_email' }],
    'All done!',
  );
  await pass(h, '2026-12-29T06:30:00-08:00');
  expect(h.model.heard('Mailroom')).toHaveLength(6);
  expect(h.api.state().list).toBeNull();
  expect(h.api.state().missed?.reason).toBe(
    'It started, then stopped: Gmail didn’t answer.',
  );
});

test('a model that was busy at first is tried again', async () => {
  await using h = await evening();
  h.system.idle = 3600;
  h.model.unavailable = 'Ollama is busy.';
  await h.restart();
  await h.daemon.idle();
  expect(h.api.state().problems).toMatchObject([
    { id: 'model', detail: 'Ollama is busy.' },
  ]);
  await expect(h.api.send({ agentId: 'main', text: 'Hi' })).rejects.toThrow(
    'Ollama is busy.',
  );
  await pass(h, '2026-12-28T23:00:00-08:00');
  expect(h.model.turns).toEqual([]);

  h.model.unavailable = null;
  h.model.script('Mailroom', ...nightWork);
  await pass(h, '2026-12-28T23:02:00-08:00');
  expect(await h.pending()).toHaveLength(1);
  expect(h.api.state().problems).toEqual([]);
});

test('a night without a model says so', async () => {
  await using h = await evening();
  h.system.idle = 3600;
  h.model.unavailable = 'Ollama isn’t running.';
  await h.restart();
  await pass(h, '2026-12-29T06:30:00-08:00');
  expect(h.api.state().missed?.reason).toBe('The model couldn’t be loaded.');
});
