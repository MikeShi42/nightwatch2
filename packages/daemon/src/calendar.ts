export interface CalendarEvent {
  id: string;
  title: string;
  /** The user's own wall time: 2026-12-29T14:00, or 2026-12-29 for all day. */
  start: string;
  end: string;
  allDay: boolean;
  location: string;
  repeats: boolean;
}

export interface Guest {
  name: string;
  email: string;
  answer: 'yes' | 'no' | 'maybe' | 'waiting';
}

export interface CalendarDetails extends CalendarEvent {
  notes: string;
  organizer: Guest | null;
  guests: Guest[];
}

const DAY = 24 * 60 * 60_000;
export const dayAfter = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY)
    .toISOString()
    .slice(0, 10);

export function isNamed(title: string, words: string) {
  const name = title.toLowerCase();
  return words
    .toLowerCase()
    .split(/\s+/)
    .every(word => name.includes(word));
}

/** What agents' tools need from a calendar. */
export interface CalendarClient {
  /** Both days are included, as 2026-12-29. */
  list(range: { from: string; to: string }): Promise<CalendarEvent[]>;
  /** Events with all the words in their name, in any order. */
  search(input: {
    words: string;
    from: string;
    to: string;
  }): Promise<CalendarEvent[]>;
  read(id: string): Promise<CalendarDetails>;
  move(input: { id: string; start: string; end: string }): Promise<void>;
  answer(input: { id: string; answer: 'yes' | 'no' }): Promise<void>;
  add(input: {
    title: string;
    start: string;
    end: string;
    location?: string | undefined;
    notes?: string | undefined;
    /** Google emails an invitation to each of them. */
    guests: string[];
  }): Promise<void>;
}
