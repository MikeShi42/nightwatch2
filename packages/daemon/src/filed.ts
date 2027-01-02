import {
  checkForm,
  formAnswers,
  type FormValues,
  type HeldAction,
} from '@nightwatch/shared';
import { randomUUID } from 'node:crypto';
import type { Clock } from './clock.ts';
import type { HeldRecord, Store } from './store.ts';
import { clip } from './tool.ts';

const DAY = 24 * 60 * 60_000;
/** With more than this, an agent is asked to choose. */
const EASY_TO_READ = 6;
/** Only an agent stuck in a loop files this many. */
const MOST_WAITING = 100;
/** Days between ideas after "Fewer ideas", and at most. */
const FEWER_IDEAS_DAYS = 14;
const FEWEST_IDEAS_DAYS = 56;
/** Only the user can say that it's done. */
const REMINDER_LASTS = 365 * DAY;
export const filedOnList = 'It’s on the list.';

export type FileRequest = Pick<
  HeldAction,
  | 'agentId'
  | 'topic'
  | 'title'
  | 'reason'
  | 'rows'
  | 'options'
  | 'form'
  | 'link'
  | 'other'
  | 'does'
  | 'emails'
  | 'pageId'
  | 'important'
> & {
  component:
    | 'update'
    | 'question'
    | 'choice'
    | 'form'
    | 'problem'
    | 'reminder'
    | 'suggestion'
    | 'page';
  /** The main button. */
  button?: string | undefined;
  needsYou?: boolean | undefined;
  expiresAt?: number | undefined;
};

/** Small models have lost a question by filing a fact on its topic. */
const asks = (component: HeldAction['component']) =>
  component === 'question' || component === 'choice' || component === 'form';

/** Everything an agent puts on the list that isn't an action to approve. */
export class Filed {
  #store: Store;
  #clock: Clock;
  #changed: () => void;
  #after: (agentId: string) => Record<string, string>;
  #ideas: { days: () => number; setDays: (days: number) => void };

  constructor(options: {
    store: Store;
    clock: Clock;
    changed: () => void;
    after: (agentId: string) => Record<string, string>;
    /** Days between ideas for new agents. 0 is none. */
    ideas: { days: () => number; setDays: (days: number) => void };
  }) {
    this.#store = options.store;
    this.#clock = options.clock;
    this.#changed = options.changed;
    this.#after = options.after;
    this.#ideas = options.ideas;
  }

  #waiting = (agentId: string) =>
    this.#store
      .heldWithStatus('pending')
      .filter(held => held.agentId === agentId);

  file({ button, expiresAt, needsYou, ...request }: FileRequest): string {
    const now = this.#clock.now();
    const waiting = this.#waiting(request.agentId);
    const old = waiting.find(({ topic }) => topic === request.topic);
    if (old && old.action !== 'filed')
      return 'The user already has a question about this on their list.';
    if (old && asks(old.component) !== asks(request.component))
      return `Not added: it would replace “${old.title}” on their list, which has the same topic. Use another topic, or clear that one first if it no longer matters.`;
    const before = old ?? this.#store.lastOn(request.agentId, request.topic);
    const says = ({
      title,
      reason,
      rows,
      options,
      form,
      link,
    }: Partial<HeldAction>) =>
      JSON.stringify([
        title,
        reason,
        rows,
        options,
        form?.fields,
        needsYou ? link?.url : undefined,
      ]);
    if (
      before &&
      (before.status === 'done' || before.status === 'declined') &&
      says(before) === says(request)
    )
      return 'The user has dealt with this. Leave it unless something changes.';
    const filed = waiting.filter(({ action }) => action === 'filed');
    if (!old && filed.length >= MOST_WAITING)
      return `You already have ${MOST_WAITING} things on the list, which is the most there can be. Clear some first.`;
    if (old)
      this.#store.saveHeld({ ...old, status: 'replaced', decidedAt: now });
    this.#store.saveHeld({
      ...request,
      id: randomUUID(),
      connection: '',
      action: 'filed',
      needsYou:
        needsYou ??
        ['question', 'choice', 'form', 'problem', 'reminder'].includes(
          request.component,
        ),
      verb: { one: button ?? '', many: '', past: '' },
      items: [],
      args: {},
      status: 'pending',
      createdAt: now,
      after: this.#after(request.agentId),
      expiresAt:
        request.component === 'reminder'
          ? now + REMINDER_LASTS
          : Math.min(expiresAt ?? now + 7 * DAY, now + 30 * DAY),
      decidedAt: null,
      told: false,
    });
    this.#changed();
    const count = filed.length + (old ? 0 : 1);
    return count > EASY_TO_READ
      ? `${filedOnList} You have ${count} things there now, and more than ${EASY_TO_READ} are hard to read. Clear what the user wouldn’t miss.`
      : filedOnList;
  }

  /** Like `answer`, for several things filled in at once. */
  answerForm(id: string, values: FormValues): string {
    const held = this.#answerable(id);
    if (!held.form) throw new Error('There is nothing to fill in here.');
    const { fields } = held.form;
    const form = { fields, values: checkForm(fields, values) };
    const answers = formAnswers(form);
    delete held.result;
    this.#store.saveHeld({
      ...held,
      form,
      status: 'executing',
      answer: clip(answers.map(({ value }) => value).join(', '), 80),
      decidedAt: this.#clock.now(),
      // The agent hears it right away.
      told: true,
    });
    this.#changed();
    return [
      held.title,
      ...answers.map(({ name, value }) => `${name}: ${value}`),
    ].join('\n');
  }

  #answerable(id: string): HeldRecord {
    const held = this.#store.held(id);
    if (!held) throw new Error('That isn’t on the list anymore.');
    // What didn't work can be tried again.
    if (!['pending', 'failed'].includes(held.status) || held.action !== 'filed')
      throw new Error('That was already answered.');
    return held;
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

  /** The user is told, and can put it back. */
  clear(agentId: string, topic: string, why: string): string {
    const old = this.#waiting(agentId).find(held => held.topic === topic);
    if (!old) return 'Nothing on the list has that topic.';
    this.#store.saveHeld({
      ...old,
      status: 'cleared',
      cleared: { why, seen: false },
      after: this.#after(agentId),
      decidedAt: this.#clock.now(),
    });
    this.#changed();
    return 'It’s off the list, and the user can see why.';
  }

  /**
   * Records the user's answer. Gives what to tell the agent, in the user's
   * words, when there is something for it to do.
   */
  answer(id: string, answer: string, button?: string): string | null {
    const held = this.#answerable(id);
    const { component, verb, other, link, title, options = [] } = held;
    const offered =
      component === 'update' || component === 'page'
        ? [other, (link ?? component === 'page') && 'Opened']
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
    const opened = answer === 'Opened' && answer !== other;
    const work = component !== 'suggestion' && !opened;
    delete held.result;
    this.#store.saveHeld({
      ...held,
      status: fewer ? 'declined' : work ? 'executing' : 'done',
      answer,
      ...(component === 'choice' && button ? { answerButton: button } : {}),
      decidedAt: this.#clock.now(),
      // The agent hears it right away, or has nothing to hear.
      told: true,
    } satisfies HeldRecord);
    this.#changed();
    if (fewer || opened) return null;
    if (component === 'suggestion') return `Yes to “${title}” Set it up.`;
    if (component === 'question' || component === 'choice')
      return `${title}: ${answer}.${button ? ` ${button}.` : ''}`;
    return `${answer} (about “${title}”)`;
  }

  /** The user said something about it that isn't one of its answers. */
  passedOn(held: HeldRecord, words: string) {
    this.#store.saveHeld({
      ...held,
      status: 'executing',
      answer: clip(words, 80),
      decidedAt: this.#clock.now(),
      told: true,
    });
    this.#changed();
  }

  /** The agent has acted on the answer, or couldn't. */
  finish(id: string, result: string, worked: boolean) {
    const held = this.#store.held(id);
    if (held?.status !== 'executing') return;
    this.#store.saveHeld({
      ...held,
      status: worked ? 'done' : 'failed',
      result,
    });
    this.#changed();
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

  /** Clears what the user doesn't have to answer. They can put it back. */
  letGo(why: string, which: (held: HeldRecord) => boolean) {
    for (const held of this.#store.heldWithStatus('pending'))
      if (!held.needsYou && held.component !== 'suggestion' && which(held))
        this.#store.saveHeld({
          ...held,
          status: 'cleared',
          cleared: { why, seen: false },
          after: this.#after(held.agentId),
          decidedAt: this.#clock.now(),
        });
  }
}
