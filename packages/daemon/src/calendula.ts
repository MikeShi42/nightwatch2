import ICAL from 'ical.js';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { MOST_TEXT } from '@nightwatch/shared';
import * as v from 'valibot';
import {
  dayAfter,
  isNamed,
  type CalendarClient,
  type CalendarEvent,
  type Guest,
} from './calendar.ts';
import type { GoogleAccount } from './daemon.ts';
import { program } from './google.ts';

const exec = promisify(execFile);
const MOST_EVENTS = 100;
const ListSchema = v.object({
  events: v.array(v.object({ id: v.string(), summary: v.nullish(v.string()) })),
});
const ReadSchema = v.object({ contents: v.string() });

const two = (n: number) => String(n).padStart(2, '0');
/** The user's own wall time, so times compare and sort as plain text. */
function wallTime(time: ICAL.Time): string {
  if (time.isDate) return time.toString();
  const date = time.toJSDate();
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

function parse(ics: string) {
  const calendar = new ICAL.Component(ICAL.parse(ics) as unknown[]);
  for (const zone of calendar.getAllSubcomponents('vtimezone'))
    ICAL.TimezoneService.register(zone);
  const events = calendar.getAllSubcomponents('vevent');
  const master = events.find(event => !event.hasProperty('recurrence-id'));
  const main = master ?? events[0];
  if (!main) throw new Error('That event is gone.');
  const repeats = events.some(event =>
    ['rrule', 'rdate', 'recurrence-id'].some(name => event.hasProperty(name)),
  );
  return { calendar, events, master, main, repeats };
}

const textOf = (event: ICAL.Component, name: string) => {
  const value = event.getFirstPropertyValue(name);
  return typeof value === 'string' ? value.trim() : '';
};
const addressOf = (property: ICAL.Property) =>
  String(property.getFirstValue())
    .replace(/^mailto:/i, '')
    .toLowerCase();
const answers: Record<string, Guest['answer']> = {
  ACCEPTED: 'yes',
  DECLINED: 'no',
  TENTATIVE: 'maybe',
};
const guest = (property: ICAL.Property): Guest => ({
  name: String(property.getParameter('cn') || ''),
  email: addressOf(property),
  answer: answers[String(property.getParameter('partstat'))] ?? 'waiting',
});

const summary = (
  id: string,
  event: ICAL.Event,
  start: ICAL.Time,
  end: ICAL.Time,
  repeats: boolean,
): CalendarEvent => ({
  id,
  title: event.summary || '(No title)',
  start: wallTime(start),
  end: wallTime(end),
  allDay: start.isDate,
  location: event.location || '',
  repeats,
});

/** Every time the event happens between the two days. */
function occurrences(id: string, ics: string, from: string, to: string) {
  const { events, master, repeats } = parse(ics);
  const found: CalendarEvent[] = [];
  const add = (event: ICAL.Event, start: ICAL.Time, end: ICAL.Time) => {
    if (textOf(event.component, 'status') === 'CANCELLED') return;
    const item = summary(id, event, start, end, repeats);
    const last = dayAfter(to, 1);
    if (item.start < last && (item.end > from || item.start >= from))
      found.push(item);
  };
  const series = master && new ICAL.Event(master);
  if (!series?.isRecurring()) {
    for (const component of events) {
      const event = new ICAL.Event(component);
      add(event, event.startDate, event.endDate);
    }
    return found;
  }
  for (const exception of events)
    if (exception !== master) series.relateException(exception);
  const each = series.iterator();
  // Goes past the last day, in case a later one was moved into it.
  const stop = dayAfter(to, 31);
  for (let n = 0; n < 50_000; n += 1) {
    const next = each.next() as ICAL.Time | undefined;
    if (!next || wallTime(next) >= stop) break;
    const { item, startDate, endDate } = series.getOccurrenceDetails(next);
    add(item, startDate, endDate);
  }
  return found;
}

const isDay = (value: string) => /^\d{4}-\d\d-\d\d$/.test(value);
function toTime(value: string): ICAL.Time {
  if (isDay(value) && Number.isFinite(Date.parse(value)))
    return ICAL.Time.fromDateString(value);
  const date = new Date(value);
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) ||
    !Number.isFinite(date.getTime())
  )
    throw new Error('Use a time such as 2026-12-29T14:00.');
  return ICAL.Time.fromJSDate(date, true);
}
function span(start: string, end: string) {
  const [from, to] = [toTime(start), toTime(end)];
  if (from.isDate !== to.isDate || to.compare(from) <= 0)
    throw new Error('The end has to be after the start.');
  return { from, to };
}

/** The user's calendar, through the Calendula command-line program. */
export function calendula(
  account: GoogleAccount,
  binary = program('calendula'),
): CalendarClient {
  // Its output can hold private plans, so errors never repeat it.
  async function command<T>(
    schema: v.GenericSchema<unknown, T>,
    args: string[],
  ): Promise<T> {
    try {
      const { stdout } = await exec(
        binary,
        [
          ...['--config', account.configPath, '--account', account.account],
          ...['--log-level', 'off', '--json', 'event', ...args],
        ],
        { timeout: 30_000, maxBuffer: 16 * 1024 * 1024 },
      );
      return v.parse(schema, JSON.parse(stdout));
    } catch {
      throw new Error(
        'Google Calendar didn’t answer. Check your connection, or connect it again.',
      );
    }
  }
  const contents = async (id: string) =>
    (await command(ReadSchema, ['read', '--', id])).contents;

  async function write(calendar: ICAL.Component, args: string[]) {
    const folder = await mkdtemp(join(tmpdir(), 'nightwatch-'));
    try {
      const path = join(folder, 'event.ics');
      await writeFile(path, `${calendar.toString()}\r\n`, { mode: 0o600 });
      await command(v.object({ id: v.string() }), [...args, path]).catch(() => {
        // It may have failed after Google took it, so nobody should just retry.
        throw new Error(
          'Google didn’t confirm it. Look in your calendar before you try again.',
        );
      });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  /** Changes one event, keeping everything about it that isn't changed. */
  async function change(
    id: string,
    edit: (event: ReturnType<typeof parse>) => void,
  ) {
    const before = await contents(id);
    const event = parse(before);
    if (event.repeats)
      throw new Error(
        'This event repeats. Change it in Google Calendar, so only the right days change.',
      );
    edit(event);
    if ((await contents(id)) !== before)
      throw new Error('The event just changed. Look at it again first.');
    await write(event.calendar, ['update', '--', id]);
  }

  /** Reads what happens between the two days, for events the test picks. */
  async function between(
    { from, to }: { from: string; to: string },
    pick: (name: string) => boolean = () => true,
  ) {
    // Google counts days in UTC, so this asks for one more on each side.
    const { events } = await command(ListSchema, [
      ...['list', '--from', dayAfter(from, -1), '--to', dayAfter(to, 1)],
    ]);
    const ids = [
      ...new Set(
        events.filter(({ summary }) => pick(summary ?? '')).map(({ id }) => id),
      ),
    ];
    if (ids.length > MOST_EVENTS)
      throw new Error('That’s a lot of events. Ask for fewer.');
    const found: CalendarEvent[] = [];
    for (let at = 0; at < ids.length; at += 4)
      for (const each of await Promise.all(
        ids
          .slice(at, at + 4)
          .map(async id => occurrences(id, await contents(id), from, to)),
      ))
        found.push(...each);
    return found.sort((a, b) => a.start.localeCompare(b.start));
  }

  return {
    async list({ from, to }) {
      if (!isDay(from) || !isDay(to) || to < from)
        throw new Error('Use days such as 2026-12-29, first to last.');
      if (dayAfter(from, 62) < to)
        throw new Error('Look at two months at a time, at most.');
      return between({ from, to });
    },

    search: ({ words, ...days }) => between(days, name => isNamed(name, words)),

    async read(id) {
      const { main, repeats } = parse(await contents(id));
      const event = new ICAL.Event(main);
      const organizer = main.getFirstProperty('organizer');
      return {
        ...summary(id, event, event.startDate, event.endDate, repeats),
        notes: textOf(main, 'description').slice(0, MOST_TEXT),
        organizer: organizer && guest(organizer),
        guests: main.getAllProperties('attendee').slice(0, 1000).map(guest),
      };
    },

    move: ({ id, start, end }) =>
      change(id, ({ main }) => {
        const { from, to } = span(start, end);
        main.removeProperty('duration');
        for (const [name, time] of [
          ['dtstart', from],
          ['dtend', to],
        ] as const) {
          main.removeProperty(name);
          main.addPropertyWithValue(name, time);
        }
        const sequence = Number(main.getFirstPropertyValue('sequence') ?? 0);
        main.updatePropertyWithValue('sequence', sequence + 1);
      }),

    answer: ({ id, answer }) =>
      change(id, ({ main }) => {
        const me = main
          .getAllProperties('attendee')
          .filter(each => addressOf(each) === account.address.toLowerCase());
        const [own] = me;
        if (!own || me.length > 1)
          throw new Error('You aren’t invited to this one.');
        own.setParameter(
          'partstat',
          answer === 'yes' ? 'ACCEPTED' : 'DECLINED',
        );
      }),

    async add({ title, start, end, location, notes, guests }) {
      const { from, to } = span(start, end);
      const calendar = new ICAL.Component('vcalendar');
      calendar.updatePropertyWithValue('version', '2.0');
      calendar.updatePropertyWithValue('prodid', '-//Nightwatch//EN');
      const event = new ICAL.Component('vevent');
      calendar.addSubcomponent(event);
      event.updatePropertyWithValue('uid', `${randomUUID()}@nightwatch.local`);
      event.updatePropertyWithValue('dtstamp', ICAL.Time.now());
      event.updatePropertyWithValue('dtstart', from);
      event.updatePropertyWithValue('dtend', to);
      event.updatePropertyWithValue('summary', title);
      if (location) event.updatePropertyWithValue('location', location);
      if (notes) event.updatePropertyWithValue('description', notes);
      if (guests.length)
        event.updatePropertyWithValue('organizer', `mailto:${account.address}`);
      for (const email of guests)
        event
          .addPropertyWithValue('attendee', `mailto:${email}`)
          .setParameter('partstat', 'NEEDS-ACTION');
      await write(calendar, ['create', '--']);
    },
  };
}
