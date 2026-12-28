import type { Schedule } from '@nightwatch/shared';
import type { SleepSpan } from './system.ts';

type NightlyRun = Schedule['runs'][number];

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

export const startOfYesterday = (now: number) => at(new Date(now), '00:00', -1);

const clockTime = (time: number) =>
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
