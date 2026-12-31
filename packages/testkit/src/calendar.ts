import {
  isNamed,
  type CalendarClient,
  type CalendarDetails,
} from '@nightwatch/daemon';

const review: CalendarDetails = {
  id: 'review',
  title: 'Design review',
  start: '2026-12-31T14:00',
  end: '2026-12-31T15:00',
  allDay: false,
  location: 'Room 4',
  repeats: false,
  notes: 'Bring the flow.',
  organizer: {
    name: 'Priya Raman',
    email: 'priya@fernhill.example',
    answer: 'yes',
  },
  guests: [
    { name: '', email: 'maya@fernhill.example', answer: 'waiting' },
    { name: 'Sam', email: 'sam@fernhill.example', answer: 'yes' },
  ],
};

/** A calendar in memory. It records everything that would have been changed. */
export class FakeCalendar implements CalendarClient {
  events: CalendarDetails[] = [structuredClone(review)];
  answered: Parameters<CalendarClient['answer']>[0][] = [];
  added: Parameters<CalendarClient['add']>[0][] = [];

  /** Something else the user has on that day. */
  block(title: string, start: string, end: string) {
    this.events.push({
      ...structuredClone(review),
      ...{ id: title, title, start, end, organizer: null, guests: [] },
    });
  }

  #find(id: string) {
    const found = this.events.find(event => event.id === id);
    if (!found) throw new Error('That event is gone.');
    return found;
  }

  list({ from, to }: { from: string; to: string }) {
    return Promise.resolve(
      this.events.filter(
        ({ start }) => start.slice(0, 10) >= from && start.slice(0, 10) <= to,
      ),
    );
  }

  async search({
    words,
    ...days
  }: {
    words: string;
    from: string;
    to: string;
  }) {
    return (await this.list(days)).filter(({ title }) => isNamed(title, words));
  }

  read(id: string) {
    return Promise.resolve(structuredClone(this.#find(id)));
  }

  move({ id, start, end }: { id: string; start: string; end: string }) {
    Object.assign(this.#find(id), { start, end });
    return Promise.resolve();
  }

  answer(input: { id: string; answer: 'yes' | 'no' }) {
    this.#find(input.id);
    this.answered.push(input);
    return Promise.resolve();
  }

  add(input: Parameters<CalendarClient['add']>[0]) {
    this.added.push(input);
    return Promise.resolve();
  }
}
