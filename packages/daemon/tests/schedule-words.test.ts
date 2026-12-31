import type { Time } from '@nightwatch/shared';
import { startHarness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';
import { scheduleInWords } from '../src/nights.ts';

const now = new Date('2026-12-28T12:00').getTime();
const base = { id: 'a', task: 'Look', exact: false, addedAt: 0 };
const nightly: Time = {
  id: 'n',
  task: 'Look',
  kind: 'nightly',
  from: '22:00',
  before: '06:00',
};
const daily = (days?: number[]): Time => ({
  ...base,
  kind: 'daily',
  time: '16:00',
  ...(days ? { days } : {}),
});
const once: Time = { ...base, kind: 'once', date: '2026-12-29', time: '16:00' };

test.each([
  ['no times', [], ''],
  ['every night', [nightly], 'Nightly'],
  ['every day', [daily()], 'Daily'],
  ['all seven days', [daily([0, 1, 2, 3, 4, 5, 6])], 'Daily'],
  ['weekdays', [daily([1, 2, 3, 4, 5])], 'Weekdays'],
  ['one day', [daily([1])], 'Weekly'],
  ['some days', [daily([1, 3])], '2× a week'],
  ['once', [once], 'Once'],
  ['a one-off beside a repeat', [once, nightly], 'Nightly'],
  ['two repeats', [nightly, daily()], 'Nightly +1'],
])('the short form of %s', (_, runs, short) => {
  expect(scheduleInWords({ runs, paused: false }, now).short).toBe(short);
});

test('a pause stops repeats, but not a one-off', () => {
  expect(scheduleInWords({ runs: [nightly], paused: true }, now)).toEqual({
    short: 'Paused',
    full: 'Paused: Every night, any time before 6 am',
  });
  expect(scheduleInWords({ runs: [nightly, once], paused: true }, now)).toEqual(
    {
      short: 'Once',
      full: 'Tomorrow around 4 pm · Paused: Every night, any time before 6 am',
    },
  );
  expect(scheduleInWords({ runs: [], paused: true }, now).full).toBe(
    'Runs only when asked',
  );
});

test('the app hears how often each agent runs', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  const { agentId } = await h.api.createAgent({ job: 'watch the bike' });
  const schedule = (id: string) =>
    h.api.state().agents.find(agent => agent.id === id)?.schedule;
  expect(schedule('inbox')?.short).toBe('Nightly');
  expect(schedule(agentId)).toEqual({
    short: '',
    full: 'Runs only when asked',
  });
  await h.api.addTime({
    agentId,
    time: { kind: 'once', date: '2026-12-31', time: '16:00', task: 'Look' },
  });
  expect(schedule(agentId)?.short).toBe('Once');
});

test('an open app hears that tomorrow became today', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  const { agentId } = await h.api.createAgent({ job: 'watch the bike' });
  const day = new Date(h.clock.now());
  day.setDate(day.getDate() + 1);
  const date = [day.getFullYear(), day.getMonth() + 1, day.getDate()]
    .map(part => String(part).padStart(2, '0'))
    .join('-');
  await h.api.addTime({
    agentId,
    time: { kind: 'once', date, time: '16:00', task: 'Look' },
  });
  let heard = '';
  h.daemon.subscribe(event => {
    if (event.type !== 'state') return;
    const agent = event.state.agents.find(({ id }) => id === agentId);
    heard = agent?.schedule.full ?? '';
  });
  day.setHours(0, 0, 30);
  while (h.clock.now() < day.getTime() + 60_000) {
    h.clock.advance(60_000);
    await h.daemon.idle();
  }
  expect(heard).toBe('Today around 4 pm');
});
