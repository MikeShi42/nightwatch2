import type { HeldAction, Plan, Reply } from '@nightwatch/shared';
import type { Approvals } from './approvals.ts';
import type { Clock } from './clock.ts';
import type { HeldRecord, Store } from './store.ts';

const DAY = 24 * 60 * 60_000;

/** What an agent made of the user's words about one thing on the list. */
export interface Wish {
  number: number;
  /** The user's own words about it. */
  words: string;
  does: 'yes' | 'no' | 'archive' | 'later' | 'answer' | 'pass_on' | 'unclear';
  /** One of the answers on offer. */
  answer?: string | undefined;
  /** The whole message, when the user wants it to say something else. */
  message?: string | undefined;
  /** What to ask when it isn't clear. */
  question?: string | undefined;
}

/** Eight in the morning, when the user starts their day. */
function tomorrow(now: number): number {
  const day = new Date(now);
  day.setDate(day.getDate() + 1);
  day.setHours(8, 0, 0, 0);
  return day.getTime();
}

const quoted = (words: string) => `“${words.trim()}”`;
const isFiled = ({ action }: HeldAction) => action === 'filed';
const yesButton = ({ component, items, verb }: HeldAction) =>
  component === 'batch' && items.length > 1
    ? `${verb.many} ${items.length}`
    : verb.one;

/**
 * The open items and what the user wants done with them. Whatever takes the
 * user's words, a message, a swipe or a voice, ends in a `Reply`, and every
 * `Reply` is carried out in one place.
 */
export class Center {
  #store: Store;
  #clock: Clock;
  #approvals: Approvals;
  #changed: () => void;
  #nameOf: (agentId: string) => string;
  #answer: (held: HeldRecord, answer: string, button?: string) => void;
  #passOn: (held: HeldRecord, words: string) => void;

  constructor(options: {
    store: Store;
    clock: Clock;
    approvals: Approvals;
    changed: () => void;
    nameOf: (agentId: string) => string;
    /** As if the user had pressed it. */
    answer: (held: HeldRecord, answer: string, button?: string) => void;
    /** Gives the agent what the user said about its item. */
    passOn: (held: HeldRecord, words: string) => void;
  }) {
    this.#store = options.store;
    this.#clock = options.clock;
    this.#approvals = options.approvals;
    this.#changed = options.changed;
    this.#nameOf = options.nameOf;
    this.#answer = options.answer;
    this.#passOn = options.passOn;
  }

  /** Main looks after everyone's. */
  #open = (agentId: string) =>
    this.#store
      .heldWithStatus('pending')
      .filter(
        held =>
          held.component !== 'suggestion' &&
          (agentId === 'main' || held.agentId === agentId),
      );

  /** The numbers the user saw when they spoke, so "two" means what it said. */
  number(agentId: string, ids: string[]) {
    this.#store.set(`numbers:${agentId}`, ids);
  }

  #numbered(agentId: string): [number, HeldRecord][] {
    const open = new Map(this.#open(agentId).map(held => [held.id, held]));
    const known = this.#store.get<string[]>(`numbers:${agentId}`, []);
    return [...new Set([...known, ...open.keys()])].flatMap((id, at) => {
      const held = open.get(id);
      return held ? [[at + 1, held] as [number, HeldRecord]] : [];
    });
  }

  /** The list in words, for the agent. Empty when nothing is open. */
  see(agentId: string): string {
    return this.#numbered(agentId)
      .map(([number, held]) => {
        const { title, reason, topic, options, items, later } = held;
        const [only] = items;
        return [
          `${number}. ${title} (${reason}) topic "${topic}"`,
          agentId === 'main' && `  from ${this.#nameOf(held.agentId)}`,
          `  ${held.needsYou ? 'needs an action from the user' : held.important ? 'important' : 'good to know'}${later ? ', put off until tomorrow' : ''}`,
          options &&
            `  answers: ${options.map(({ name }) => quoted(name)).join(', ')}`,
          held.other && `  the user can also press ${quoted(held.other)}`,
          items.length === 1 &&
            only?.editable &&
            `  the message waiting to go out: ${quoted(only.body)}`,
        ]
          .filter(Boolean)
          .join('\n');
      })
      .join('\n');
  }

  /** Shows the user what each of their replies will do. Does none of it. */
  plan(agentId: string, wishes: Wish[]): string {
    const numbered = new Map(this.#numbered(agentId));
    const lines = wishes.map(wish => {
      const held = numbered.get(wish.number);
      if (!held)
        return `${wish.number}: there is no open item with this number.`;
      const plan = this.#planFor(held, wish);
      if (typeof plan === 'string') return `${wish.number}: not added. ${plan}`;
      this.#store.saveHeld({ ...held, plan });
      return `${wish.number}: saved. ${plan.reply ? plan.says : 'The user is asked.'}`;
    });
    this.#changed();
    return `${lines.join('\n')}\nWhat is saved shows on their list, and happens when they press Do. Don’t save it again. End with one short sentence telling them to press Do.`;
  }

  #planFor(held: HeldRecord, wish: Wish): Plan | string {
    const { words, does, answer, message, question } = wish;
    const says = (reply: Reply, label: string): Plan => ({
      reply,
      says: label,
    });
    switch (does) {
      case 'unclear':
        return question
          ? { reply: null, says: question }
          : 'Put what to ask in question.';
      case 'later':
        return says(
          { does: 'later', until: tomorrow(this.#clock.now()) },
          'Remind me tomorrow',
        );
      case 'pass_on':
        return says(
          { does: 'passOn', words },
          `Tell ${this.#nameOf(held.agentId)} ${quoted(words)}`,
        );
      case 'archive':
        if (held.action === 'gmail.archive')
          return says({ does: 'approve', edits: {} }, yesButton(held));
        return held.emails?.length || held.items.some(({ answers }) => answers)
          ? says({ does: 'archive' }, 'Archive the email')
          : 'There is no email to archive here. Use no to take it off the list.';
      case 'no':
        return says(
          { does: 'decline' },
          ['update', 'page'].includes(held.component) ? 'Dismiss' : 'Not now',
        );
      case 'answer':
        return this.#answerFor(held, answer ?? words);
      case 'yes':
        return this.#yesFor(held, message);
    }
  }

  #answerFor(held: HeldRecord, answer: string): Plan | string {
    const name = held.options?.find(
      option => option.name.toLowerCase() === answer.trim().toLowerCase(),
    )?.name;
    if (name)
      return {
        reply: {
          does: 'answer',
          answer: name,
          ...(held.component === 'choice' ? { button: held.verb.one } : {}),
        },
        says: name,
      };
    if (held.other && held.other.toLowerCase() === answer.trim().toLowerCase())
      return {
        reply: isFiled(held)
          ? { does: 'answer', answer: held.other }
          : { does: 'decline', answer: held.other },
        says: held.other,
      };
    return held.component === 'form'
      ? { reply: null, says: 'Open it and fill it in.' }
      : 'That isn’t one of the answers. Use one exactly as see_items gives it, or unclear.';
  }

  #yesFor(held: HeldRecord, message?: string): Plan | string {
    if (!isFiled(held)) {
      const [only] = held.items;
      if (message === undefined)
        return {
          reply: { does: 'approve', edits: {} },
          says: yesButton(held),
        };
      if (held.items.length !== 1 || !only?.editable)
        return 'Its words can’t be changed here. Use pass_on.';
      return {
        reply: { does: 'approve', edits: { [only.key]: message } },
        says: `${held.verb.one}, with your change`,
      };
    }
    switch (held.component) {
      case 'problem':
        return {
          reply: { does: 'answer', answer: held.verb.one },
          says: held.verb.one,
        };
      case 'reminder':
        return { reply: { does: 'decline' }, says: 'Mark done' };
      case 'question':
      case 'choice':
      case 'form':
        return 'It asks for an answer. Use answer with one of them, or unclear.';
      default:
        return held.other
          ? {
              reply: { does: 'answer', answer: held.other },
              says: held.other,
            }
          : { reply: { does: 'decline' }, says: 'Got it' };
    }
  }

  /** Forgets what the user said about these. */
  drop(ids: string[]) {
    for (const id of ids) {
      const held = this.#store.held(id);
      if (held?.status !== 'pending' || !held.plan) continue;
      const copy = { ...held };
      delete copy.plan;
      this.#store.saveHeld(copy);
    }
    this.#changed();
  }

  /** Does what the user saw planned. One that fails says so and stays open. */
  async carryOut(ids: string[]) {
    for (const id of ids) {
      const held = this.#store.held(id);
      const reply = held?.status === 'pending' && held.plan?.reply;
      if (!reply) continue;
      this.drop([id]);
      try {
        await this.reply(id, reply);
      } catch (error) {
        const now = this.#store.held(id);
        if (now?.status !== 'pending') continue;
        const says = error instanceof Error ? error.message : String(error);
        this.#store.saveHeld({ ...now, plan: { reply: null, says } });
        this.#changed();
      }
    }
  }

  /** The one way from what the user wants to what happens. */
  async reply(id: string, reply: Reply) {
    const held = this.#store.held(id);
    if (held?.status !== 'pending')
      throw new Error('That was already answered.');
    switch (reply.does) {
      case 'approve':
        await this.#approvals.approve(
          id,
          held.items.map(({ key }) => key),
          reply.edits,
        );
        return;
      case 'archive':
        await this.#approvals.archive(id);
        return;
      case 'decline':
        this.#approvals.decline(id, reply.answer);
        return;
      case 'answer':
        this.#answer(held, reply.answer, reply.button);
        return;
      case 'passOn':
        this.#passOn(held, reply.words);
        return;
      case 'later':
        this.#store.saveHeld({
          ...held,
          later: reply.until,
          // It can't run out while it is put off.
          expiresAt: Math.max(held.expiresAt, reply.until + DAY),
        });
        this.#changed();
    }
  }

  putOff(id: string) {
    return this.reply(id, {
      does: 'later',
      until: tomorrow(this.#clock.now()),
    });
  }

  /** Brings back what was put off until now. */
  wake() {
    const now = this.#clock.now();
    const due = this.#store
      .heldWithStatus('pending')
      .filter(({ later }) => later !== undefined && later <= now);
    for (const held of due) {
      const copy = { ...held };
      delete copy.later;
      this.#store.saveHeld(copy);
    }
    if (due.length) this.#changed();
  }

  /** Puts back something that was cleared, or put off. */
  restore(id: string) {
    const held = this.#store.held(id);
    if (held?.status !== 'cleared' && held?.later === undefined)
      throw new Error('That is on the list already, or was answered.');
    const copy = { ...held };
    delete copy.cleared;
    delete copy.later;
    delete copy.plan;
    this.#store.saveHeld({
      ...copy,
      status: 'pending',
      decidedAt: null,
      expiresAt: Math.max(held.expiresAt, this.#clock.now() + 7 * DAY),
    });
    this.#changed();
  }

  /** The user has seen that these were cleared. */
  sawCleared(ids: string[]) {
    for (const id of ids) {
      const held = this.#store.held(id);
      if (held?.status !== 'cleared' || !held.cleared) continue;
      this.#store.saveHeld({
        ...held,
        cleared: { ...held.cleared, seen: true },
      });
    }
    this.#changed();
  }
}
