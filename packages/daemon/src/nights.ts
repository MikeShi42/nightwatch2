import type { Schedule, Time } from '@nightwatch/shared';
import type { SleepSpan } from './system.ts';

type NightlyRun = Extract<Time, { kind: 'nightly' }>;

export interface Night {
  /** The date it started on, such as 2026-12-28. */
  id: string;
  start: number;
  end: number;
}

const at = (day: Date, time: string, addDays = 0) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate() + addDays,
    hours,
    minutes,
  ).getTime();
};

const dayId = (time: number) => {
  const day = new Date(time);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
};

/** The newest night that has started: the current one, or the last one. */
export function latestNight(
  { from, before }: Pick<NightlyRun, 'from' | 'before'>,
  now: number,
): Night {
  const today = new Date(now);
  const overnight = before <= from ? 1 : 0;
  const back = at(today, from) > now ? -1 : 0;
  const start = at(today, from, back);
  return { id: dayId(start), start, end: at(today, before, back + overnight) };
}

const HOUR = 3_600_000;
/** A time missed by more than this has lost its point. */
const LATE = 12 * HOUR;

/** The newest moment a time came round, if it is still worth acting on. */
export function latestTime(entry: Time, now: number): Night | undefined {
  if (entry.kind === 'nightly') return latestNight(entry, now);
  const night = (start: number, end: number): Night | undefined =>
    start <= now && now < end && start >= entry.addedAt
      ? { id: `${entry.id}@${new Date(start).toISOString()}`, start, end }
      : undefined;
  if (entry.kind === 'once') {
    const start = at(new Date(`${entry.date}T00:00`), entry.time);
    return night(start, Infinity);
  }
  for (const back of [0, -1]) {
    const start = at(new Date(now), entry.time, back);
    const right = entry.days?.includes(new Date(start).getDay()) ?? true;
    const found = right ? night(start, start + LATE) : undefined;
    if (found) return found;
  }
  return undefined;
}

const clockWords = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return `${hours % 12 || 12}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''} ${hours < 12 ? 'am' : 'pm'}`;
};
const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A time in the user's words, such as "Tomorrow around 4 pm". */
export function timeInWords(entry: Time, now: number): string {
  if (entry.kind === 'nightly')
    return `Every night, any time before ${clockWords(entry.before)}`;
  const when = `${entry.exact ? 'at' : 'around'} ${clockWords(entry.time)}`;
  if (entry.kind === 'daily') {
    const { days } = entry;
    if (!days || days.length === 7) return `Every day ${when}`;
    if (days.length === 5 && !days.includes(0) && !days.includes(6))
      return `Every weekday ${when}`;
    return `${[...days]
      .sort()
      .map(day => dayNames[day])
      .join(', ')} ${when}`;
  }
  const date = new Date(`${entry.date}T00:00`);
  const away = Math.round(
    (date.getTime() - at(new Date(now), '00:00')) / (24 * HOUR),
  );
  const name =
    away === 0
      ? 'Today'
      : away === 1
        ? 'Tomorrow'
        : date.toLocaleDateString('en-US', {
            weekday: away > 0 && away < 7 ? 'long' : undefined,
            ...(away > 0 && away < 7 ? {} : { month: 'short', day: 'numeric' }),
          });
  return `${name} ${when}`;
}

/** How often a repeating time comes round, short enough for the sidebar. */
function oftenInWords(entry: Exclude<Time, { kind: 'once' }>): string {
  if (entry.kind === 'nightly') return 'Nightly';
  const days = new Set(entry.days ?? [0, 1, 2, 3, 4, 5, 6]);
  if (days.size === 7) return 'Daily';
  if (days.size === 5 && !days.has(0) && !days.has(6)) return 'Weekdays';
  return days.size === 1 ? 'Weekly' : `${days.size}× a week`;
}

/** An agent's whole schedule. A pause stops what repeats, not a one-off. */
export function scheduleInWords(
  { runs, paused }: Pick<Schedule, 'runs' | 'paused'>,
  now: number,
): { short: string; full: string } {
  if (!runs.length) return { short: '', full: 'Runs only when asked' };
  const repeats = runs.filter(entry => entry.kind !== 'once');
  const once = runs.filter(entry => entry.kind === 'once');
  const words = (entries: Time[]) =>
    entries.map(entry => timeInWords(entry, now)).join(' · ');
  const [first] = repeats;
  if (!first) return { short: 'Once', full: words(once) };
  if (paused) {
    const stopped = `Paused: ${words(repeats)}`;
    return once.length
      ? { short: 'Once', full: `${words(once)} · ${stopped}` }
      : { short: 'Paused', full: stopped };
  }
  const more = repeats.length > 1 ? ` +${repeats.length - 1}` : '';
  return { short: `${oftenInWords(first)}${more}`, full: words(runs) };
}

export const dayOf = dayId;
/** When the day this many days ago began. */
export const startOfDay = (now: number, daysAgo = 0) =>
  at(new Date(now), '00:00', -daysAgo);
export const startOfYesterday = (now: number) => startOfDay(now, 1);

export const clockTime = (time: number) =>
  new Date(time)
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    .replaceAll(' ', ' ')
    .toLowerCase();

export type Blocker = 'battery' | 'in use' | 'model';

/** Why nothing ran, using what macOS recorded. */
export function whyNothingRan(
  night: Night,
  sleeps: SleepSpan[],
  blocker: Blocker | undefined,
  error: string | undefined,
): string {
  if (error) return `It started, then stopped: ${error}`;
  const overlap = (span: SleepSpan) =>
    Math.min(span.end, night.end) - Math.max(span.start, night.start);
  const longest = sleeps
    .filter(span => overlap(span) > 0)
    .sort((a, b) => overlap(b) - overlap(a))[0];
  if (longest && overlap(longest) > (night.end - night.start) / 2)
    return `Your Mac was asleep from ${clockTime(longest.start)} to ${clockTime(longest.end)}${longest.lidClosed ? ', with the lid closed' : ''}.`;
  if (blocker === 'battery') return 'Your Mac was running on battery.';
  if (blocker === 'in use') return 'Your Mac was in use all night.';
  if (blocker === 'model') return 'The model couldn’t be loaded.';
  if (longest) return 'Your Mac was asleep for part of the night.';
  return 'Nightwatch wasn’t running.';
}
