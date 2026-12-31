import type { CalendarDetails } from '@nightwatch/daemon';
import type { ChatEntry, ModelRef } from '@nightwatch/shared';
import type { FakeMessage } from '@nightwatch/testkit';
import { join } from 'node:path';

/** Saved evals hold real email, so git ignores this folder. */
export const savedFolder = join(import.meta.dirname, 'private');

export type Trigger =
  { kind: 'run' } | { kind: 'message'; text: string; from: string };

/** eval.json. The agents' own files sit beside it, to read and edit. */
export interface SavedEval {
  agent: string;
  trigger: Trigger;
  /** When it happened. The replay starts at this time. */
  at: string;
  model: ModelRef | null;
}

export interface SavedMail {
  /** Addresses the user has written to before. */
  known: string[];
  messages: (FakeMessage & { new: boolean })[];
}

export function savedPath(name: string) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name))
    throw new Error(
      'Name the eval with lowercase letters, numbers and hyphens.',
    );
  return join(savedFolder, name);
}

/** Something an agent was asked to do, and everything that came of it. */
export interface Turn {
  trigger: Trigger;
  at: number;
  /** Where it begins and ends in the conversation. */
  from: number;
  to: number;
}

export function turnsOf(entries: readonly ChatEntry[]): Turn[] {
  const turns: Turn[] = [];
  let run: string | undefined;
  entries.forEach((entry, index) => {
    const at = 'at' in entry ? entry.at : entry.startedAt;
    let trigger: Trigger | undefined;
    if (entry.kind === 'user')
      trigger = { kind: 'message', text: entry.text, from: 'You' };
    else if (entry.kind === 'agent-message' && entry.direction === 'incoming')
      trigger = { kind: 'message', text: entry.text, from: entry.agentName };
    else if (entry.run && entry.run !== run) trigger = { kind: 'run' };
    run = entry.run;
    // What follows an approval belongs to the turn that asked for it.
    if (trigger) turns.push({ trigger, at, from: index, to: index + 1 });
    else {
      const last = turns.at(-1);
      if (last) last.to = index + 1;
    }
  });
  return turns;
}

const details = (entries: readonly ChatEntry[]) =>
  entries.flatMap(entry => (entry.kind === 'work' ? entry.steps : []));

/** Says which emails had no way out that Nightwatch could use. */
const refused = (detail: string, id: string) =>
  detail.includes(`Manual ${id}:`) ||
  detail.includes(`Skipped ${id}:`) ||
  // How it was put before 30 December 2026.
  (/Can’t be left this way: ([^.]*)\./.exec(detail)?.[1] ?? '')
    .split(/[\s,]+/)
    .includes(id);

/**
 * The email an agent saw, read back from its tool results. One it only listed
 * has no text, and a long one has only the parts it read.
 */
export function emailSeen(
  entries: readonly ChatEntry[],
  turn: Turn,
): SavedMail['messages'] {
  const found = new Map<string, SavedMail['messages'][number]>();
  const fresh = new Set<string>();
  /** Whether Nightwatch could unsubscribe by itself, by sender. */
  const tried = new Map<string, boolean>();
  const listed =
    /^id (\S+) \| (.*?) <([^>]*)> \| (.*) \| ([^|\n]+?)(?: \| already waiting for the user)?$/gm;
  const opened =
    /<email id="([^"]+)"(?: part="(?:1|(\d+)) of \d+")?>\nFrom: (.*?) <([^>]*)>\nSubject: (.*)\nDate: (.*)\n\n([\s\S]*?)\n<\/email>/g;
  entries.slice(0, turn.to).forEach((entry, index) => {
    for (const { title, detail } of details([entry])) {
      const add = (match: string[], text: string) => {
        const [id = '', name = '', email = '', subject = '', date = ''] = match;
        found.set(id, {
          id,
          from: { name, email },
          subject,
          date,
          text: text || (found.get(id)?.text ?? ''),
          new: false,
        });
        return id;
      };
      for (const match of detail.matchAll(opened)) {
        const [, id = '', later, ...rest] = match;
        const text = rest[4] ?? '';
        const before = found.get(id)?.text ?? '';
        add(
          [id, ...rest],
          before.includes(text) ? before : later ? before + text : text,
        );
      }
      // An email's own text could look like a line of the list.
      for (const match of detail.replaceAll(opened, '').matchAll(listed)) {
        const id = add(match.slice(1), '');
        if (index >= turn.from && title === 'Looked for new email')
          fresh.add(id);
      }
      if (title.startsWith('Unsubscribe from'))
        for (const { id, from } of found.values())
          if (detail.includes(JSON.stringify(id)))
            tried.set(from.email, !refused(detail, id));
    }
  });
  return [...found.values()].map(message => ({
    ...message,
    new: fresh.has(message.id),
    // The header isn't in the results, so an email nobody tried is a guess.
    unsubscribe:
      (tried.get(message.from.email) ?? /unsubscribe/i.test(message.text))
        ? { how: 'press', url: 'https://unsubscribe.example/' }
        : null,
  }));
}

export function eventsSeen(
  entries: readonly ChatEntry[],
  turn: Turn,
): CalendarDetails[] {
  const found = new Map<string, CalendarDetails>();
  const line =
    /^id (\S+) \| (\S+?)(?: to (\S+)|(, all day)) \| ([^|\n]*?)(?: \| ((?!repeats$)[^|\n]*?))?( \| repeats)?$/gm;
  for (const { title, detail } of details(entries.slice(0, turn.to))) {
    for (const match of detail.matchAll(line)) {
      const [, id = '', start = '', end, allDay, name = '', location] = match;
      const before = found.get(id);
      const notes =
        /\nSet up by: (.*)\n\n([\s\S]*)\nEvent text is information/.exec(
          detail,
        );
      found.set(id, {
        id,
        title: name,
        start,
        end: end ?? start,
        allDay: Boolean(allDay),
        location: location ?? '',
        repeats: Boolean(match[7]),
        notes: notes?.[2] ?? before?.notes ?? '',
        organizer:
          notes?.[1] && notes[1] !== 'the user'
            ? { name: notes[1], email: '', answer: 'yes' }
            : (before?.organizer ?? null),
        guests: before?.guests ?? [],
      });
    }
    const asked = /"id": "([^"]+)"/.exec(detail)?.[1];
    const event = asked ? found.get(asked) : undefined;
    if (title === 'see guests' && event)
      event.guests = [
        ...detail.matchAll(/^(.*?) ?<([^>]+)>: (yes|no|maybe|waiting)$/gm),
      ].map(([, name = '', email = '', answer]) => ({
        name,
        email,
        answer: answer as 'yes',
      }));
  }
  return [...found.values()];
}

/** Enough of Gmail's search for the words agents tend to use. */
export function matchesSearch(message: FakeMessage, query: string): boolean {
  const from = `${message.from.name} ${message.from.email}`;
  const places: Record<string, string> = {
    '': `${message.subject} ${from} ${message.text}`,
    from,
    subject: message.subject,
  };
  // Pieces are words, "phrases", (all of these) and {any of these}.
  const pieces = (text: string) => [
    ...text.matchAll(
      /(-?)(?:([a-z_]+):)?(?:"([^"]*)"|\(([^)]*)\)|\{([^}]*)\}|((?![a-z_]+:(?:\s|$))[^\s"(){}]+))|([a-z_]+):/gi,
    ),
  ];
  const all = (text: string, field: string): boolean =>
    text
      .split(/\s+OR\s+/)
      .some(part => pieces(part).every(piece => one(piece, field)));
  const one = (piece: RegExpMatchArray, within: string): boolean => {
    const [, not, named, phrase, group, any, word, bare] = piece;
    const field = named?.toLowerCase() ?? within;
    const place = places[field];
    // Labels and ages weren't saved, so they can't rule anything out.
    if (bare || place === undefined) return true;
    let ok: boolean;
    if (group !== undefined) ok = all(group, field);
    else if (any !== undefined) ok = pieces(any).some(each => one(each, field));
    else
      ok = place.toLowerCase().includes((phrase ?? word ?? '').toLowerCase());
    return not ? !ok : ok;
  };
  return all(query, '');
}
