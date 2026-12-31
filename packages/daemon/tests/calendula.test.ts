import { calendula } from '@nightwatch/daemon';
import { calendarFixture } from '@nightwatch/testkit';
import { expect, test } from 'vitest';

// The real Calendula program, against a calendar in a folder.
test('it lists what really happens on those days', async () => {
  await using box = await calendarFixture();
  const events = await calendula(box.account).list({
    from: '2026-12-29',
    to: '2027-01-01',
  });
  // Wednesday's standup was skipped and the lunch was cancelled.
  expect(events.map(({ title, start }) => [title, start])).toEqual([
    ['Late call', '2026-12-29T23:00'],
    ['Design review', '2026-12-31T14:00'],
    ['New Year', '2027-01-01'],
    ['Standup', '2027-01-01T09:00'],
  ]);
});

test('it finds events by name across a whole year', async () => {
  await using box = await calendarFixture();
  const search = async (words: string) =>
    (
      await calendula(box.account).search({
        words,
        from: '2026-11-27',
        to: '2027-12-28',
      })
    ).map(({ title, start }) => [title, start]);
  expect(await search('review design')).toEqual([
    ['Design review', '2026-12-31T14:00'],
  ]);
  expect((await search('standup')).slice(0, 2)).toEqual([
    ['Standup', '2026-12-28T09:00'],
    ['Standup', '2027-01-01T09:00'],
  ]);
  expect(await search('lunch')).toEqual([]);
});

test('it reads who is invited', async () => {
  await using box = await calendarFixture();
  const calendar = calendula(box.account);
  const [review] = await calendar.list({
    from: '2026-12-31',
    to: '2026-12-31',
  });
  expect(await calendar.read(review?.id ?? '')).toMatchObject({
    location: 'Room 4',
    notes: 'Bring the flow.',
    organizer: { name: 'Priya Raman', email: 'priya@fernhill.example' },
    guests: [
      { email: 'maya@fernhill.example', answer: 'waiting' },
      { name: 'Sam', answer: 'yes' },
    ],
  });
});

test('moving and answering change that and nothing else', async () => {
  await using box = await calendarFixture();
  const calendar = calendula(box.account);
  const [review] = await calendar.list({
    from: '2026-12-31',
    to: '2026-12-31',
  });
  const id = review?.id ?? '';
  await calendar.move({
    id,
    start: '2026-12-31T16:30',
    end: '2026-12-31T17:00',
  });
  await calendar.answer({ id, answer: 'yes' });
  expect(await calendar.read(id)).toMatchObject({
    title: 'Design review',
    start: '2026-12-31T16:30',
    end: '2026-12-31T17:00',
    guests: [{ answer: 'yes' }, { name: 'Sam', answer: 'yes' }],
  });
  expect((await box.stored()).join('')).toContain('X-KEPT:yes');
});

test('it leaves repeating events alone', async () => {
  await using box = await calendarFixture();
  const calendar = calendula(box.account);
  const standup = (
    await calendar.list({ from: '2026-12-28', to: '2026-12-28' })
  ).find(({ title }) => title === 'Standup');
  const before = await box.stored();
  await expect(
    calendar.move({
      id: standup?.id ?? '',
      start: '2027-01-01T10:00',
      end: '2027-01-01T10:15',
    }),
  ).rejects.toThrow('repeats');
  expect(await box.stored()).toEqual(before);
});

test('it adds an event with guests', async () => {
  await using box = await calendarFixture();
  await calendula(box.account).add({
    title: 'Coffee, maybe',
    start: '2027-01-04T10:00',
    end: '2027-01-04T10:30',
    guests: ['lena@home.example'],
  });
  const added = (await box.stored()).find(text => text.includes('Coffee'));
  expect(added).toContain('DTSTART:20270104T180000Z');
  expect(added).toMatch(
    /ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:lena@home\.example/,
  );
  expect(added).toContain('ORGANIZER:mailto:maya@fernhill.example');
  await expect(
    calendula(box.account).add({
      title: 'Backwards',
      start: '2027-01-04T10:00',
      end: '2027-01-04T09:00',
      guests: [],
    }),
  ).rejects.toThrow('after the start');
});
