import type { HeldAction } from '@nightwatch/shared';
import { randomUUID } from 'node:crypto';
import type { Approvals } from './approvals.ts';
import type { Clock } from './clock.ts';
import type { HeldRecord, Store } from './store.ts';

const DAY = 24 * 60 * 60_000;
/** An agent with more to say than this has to choose. */
const MOST_WAITING = 6;
/** Days between ideas after "Fewer ideas", and at most. */
const FEWER_IDEAS_DAYS = 14;
const FEWEST_IDEAS_DAYS = 56;

export type FileRequest = Pick<
  HeldAction,
  | 'agentId'
  | 'topic'
  | 'title'
  | 'reason'
  | 'rows'
  | 'options'
  | 'link'
  | 'other'
  | 'pageId'
> & {
  component:
    'update' | 'question' | 'choice' | 'problem' | 'suggestion' | 'page';
  /** The main button. */
  button?: string | undefined;
  expiresAt?: number | undefined;
};

/** Everything an agent puts on the list that isn't an action to approve. */
export class Filed {
  #store: Store;
  #clock: Clock;
  #approvals: Approvals;
  #changed: () => void;
  #ideas: { days: () => number; setDays: (days: number) => void };

  constructor(options: {
    store: Store;
    clock: Clock;
    approvals: Approvals;
    changed: () => void;
    /** Days between ideas for new agents. 0 is none. */
    ideas: { days: () => number; setDays: (days: number) => void };
  }) {
    this.#store = options.store;
    this.#clock = options.clock;
    this.#approvals = options.approvals;
    this.#changed = options.changed;
    this.#ideas = options.ideas;
  }

  #waiting = (agentId: string) =>
    this.#store
      .heldWithStatus('pending')
      .filter(held => held.agentId === agentId);

  file({ button, expiresAt, ...request }: FileRequest): string {
    const now = this.#clock.now();
    const waiting = this.#waiting(request.agentId);
    const old = waiting.find(({ topic }) => topic === request.topic);
    if (old && old.action !== 'filed')
      return 'The user already has a question about this on their list.';
    const before = old ?? this.#store.lastOn(request.agentId, request.topic);
    const says = ({ title, reason, rows, options }: Partial<HeldAction>) =>
      JSON.stringify([title, reason, rows, options]);
    if (
      before &&
      (before.status === 'done' || before.status === 'declined') &&
      says(before) === says(request)
    )
      return 'The user has dealt with this. Leave it unless something changes.';
    const filed = waiting.filter(({ action }) => action === 'filed');
    if (!old && filed.length >= MOST_WAITING)
      return `You already have ${MOST_WAITING} things on the list. Leave this out, or clear a less important one first.`;
    if (old)
      this.#store.saveHeld({ ...old, status: 'replaced', decidedAt: now });
    this.#store.saveHeld({
      ...request,
      id: randomUUID(),
      connection: '',
      action: 'filed',
      needsYou: ['question', 'choice', 'problem'].includes(request.component),
      verb: { one: button ?? '', many: '', past: '' },
      items: [],
      args: {},
      status: 'pending',
      createdAt: now,
      expiresAt: Math.min(expiresAt ?? now + 7 * DAY, now + 30 * DAY),
      decidedAt: null,
      told: false,
    });
    this.#changed();
    return 'It’s on the list.';
  }

  /** An idea nobody asked for. Few of them, and never one refused before. */
  suggest(request: Omit<FileRequest, 'component' | 'button'>): string {
    const now = this.#clock.now();
    if (this.#store.get<string[]>('ideas:no', []).includes(request.topic))
      return 'The user said no to this before. Drop it.';
    const days = this.#ideas.days();
    if (
      days === 0 ||
      now <
        (this.#store.get<number | null>('ideas:last', null) ?? -Infinity) +
          days * DAY
    )
      return 'Not now. The user wants few ideas. Drop it.';
    const result = this.file({
      ...request,
      component: 'suggestion',
      button: 'Set it up',
    });
    this.#store.set('ideas:last', now);
    return result;
  }

  clear(agentId: string, topic: string): string {
    const old = this.#waiting(agentId).find(held => held.topic === topic);
    if (!old) return 'Nothing on the list has that topic.';
    this.#store.saveHeld({
      ...old,
      status: 'replaced',
      decidedAt: this.#clock.now(),
    });
    this.#changed();
    return 'It’s off the list.';
  }

  /** Records the user's answer. A yes to an idea comes back as their words. */
  answer(id: string, answer: string, button?: string): string | null {
    const held = this.#store.held(id);
    if (!held) throw new Error('That isn’t on the list anymore.');
    if (held.status !== 'pending' || held.action !== 'filed')
      throw new Error('That was already answered.');
    const { component, verb, other, link, options = [] } = held;
    const offered =
      component === 'update' || component === 'page'
        ? ['Got it', other, (link ?? component === 'page') && 'Opened']
        : component === 'suggestion'
          ? [verb.one, 'Fewer ideas']
          : component === 'problem'
            ? [verb.one]
            : options.map(({ name }) => name);
    if (!offered.includes(answer))
      throw new Error('That isn’t one of the answers.');
    if (button !== undefined && ![verb.one, other].includes(button))
      throw new Error('That isn’t one of the buttons.');
    const fewer = component === 'suggestion' && answer === 'Fewer ideas';
    if (fewer) this.#fewerIdeas();
    this.#store.saveHeld({
      ...held,
      status: fewer ? 'declined' : 'done',
      answer,
      ...(button ? { pressed: button } : {}),
      decidedAt: this.#clock.now(),
      // Having read something is no news for the agent.
      told:
        component === 'suggestion' ||
        component === 'page' ||
        (component === 'update' && answer !== other),
    } satisfies HeldRecord);
    this.#changed();
    this.#approvals.tellSoon();
    return component === 'suggestion' && !fewer
      ? `Yes to “${held.title}” Set it up.`
      : null;
  }

  #fewerIdeas() {
    const days = this.#ideas.days();
    this.#ideas.setDays(
      days < FEWER_IDEAS_DAYS
        ? FEWER_IDEAS_DAYS
        : Math.min(days * 2, FEWEST_IDEAS_DAYS),
    );
    this.#store.set('ideas:last', this.#clock.now());
  }

  /** Drops what the user doesn't have to answer. They can still look it up. */
  letGo(which: (held: HeldRecord) => boolean) {
    for (const held of this.#store.heldWithStatus('pending'))
      if (!held.needsYou && held.component !== 'suggestion' && which(held))
        this.#store.saveHeld({
          ...held,
          status: 'expired',
          decidedAt: this.#clock.now(),
        });
  }
}
