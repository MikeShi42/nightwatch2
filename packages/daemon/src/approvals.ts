import type { HeldItem } from '@nightwatch/shared';
import { randomUUID } from 'node:crypto';
import { accessTo, type ActionId } from './actions.ts';
import type { Clock } from './clock.ts';
import type { Files } from './files.ts';
import type { HeldRecord, Store } from './store.ts';

const DAY = 24 * 60 * 60_000;
const TELL_AFTER = 30_000;

export interface HoldItem {
  key: string;
  /** What to check again when the user says yes. */
  action: ActionId;
  label: string;
  detail: string;
  body: string;
  subject?: string;
  editable: boolean;
  args: Record<string, unknown>;
}

export interface HoldRequest {
  agentId: string;
  connection: string;
  /** Which carrier-out in `Carry` performs it. */
  action: string;
  component: HeldRecord['component'];
  topic: string;
  title: (count: number) => string;
  reason: string;
  verb: HeldRecord['verb'];
  items: HoldItem[];
}

/** Does one approved item, with `body` as the user left it. */
export type Carry = (
  args: Record<string, unknown>,
  body: string,
) => Promise<void>;

/**
 * Actions waiting for the user. Each keeps the exact arguments, so what was
 * shown is what happens, at most once, even after a restart.
 */
export class Approvals {
  #store: Store;
  #files: Files;
  #clock: Clock;
  #carry: Record<string, Carry>;
  #changed: () => void;
  #tell: (agentId: string, text: string) => void;
  #cancelTell: (() => void) | undefined;

  constructor(options: {
    store: Store;
    files: Files;
    clock: Clock;
    carry: Record<string, Carry>;
    changed: () => void;
    tell: (agentId: string, text: string) => void;
  }) {
    this.#store = options.store;
    this.#files = options.files;
    this.#clock = options.clock;
    this.#carry = options.carry;
    this.#changed = options.changed;
    this.#tell = options.tell;
    // It stopped part way, so nobody knows whether it happened.
    for (const held of this.#store.heldWithStatus('executing'))
      this.#store.saveHeld({ ...held, status: 'uncertain' });
    if (this.#store.untold().length) this.#tellSoon();
  }

  hold(request: HoldRequest): HeldRecord {
    const now = this.#clock.now();
    const keys = new Set(request.items.map(item => item.key));
    const items = new Map<string, HeldItem>();
    const args: HeldRecord['args'] = {};
    for (const old of this.#store.heldWithStatus('pending')) {
      if (old.agentId !== request.agentId || old.action !== request.action)
        continue;
      const kept = old.items.filter(item => !keys.has(item.key));
      if (old.topic === request.topic) {
        for (const item of kept) {
          items.set(item.key, item);
          args[item.key] = old.args[item.key] ?? {};
        }
        this.#store.saveHeld({ ...old, status: 'replaced', decidedAt: now });
      } else if (kept.length === 0) {
        this.#store.saveHeld({ ...old, status: 'replaced', decidedAt: now });
      } else if (kept.length < old.items.length) {
        this.#store.saveHeld({ ...old, items: kept });
      }
    }
    for (const { args: exact, action, ...item } of request.items) {
      items.set(item.key, { ...item, status: 'pending' });
      args[item.key] = { ...exact, $action: action };
    }
    const held: HeldRecord = {
      id: randomUUID(),
      agentId: request.agentId,
      connection: request.connection,
      action: request.action,
      component: request.component,
      topic: request.topic,
      title: request.title(items.size),
      reason: request.reason,
      verb: request.verb,
      items: [...items.values()],
      args,
      status: 'pending',
      createdAt: now,
      expiresAt: now + 7 * DAY,
      decidedAt: null,
      told: false,
    };
    this.#store.saveHeld(held);
    this.#changed();
    return held;
  }

  waitingKeys = (agentId: string) =>
    new Set(
      this.#store
        .heldWithStatus('pending')
        .filter(held => held.agentId === agentId)
        .flatMap(held => held.items.map(item => item.key)),
    );

  #pending(id: string) {
    const held = this.#store.held(id);
    if (!held) throw new Error('That isn’t on the list anymore.');
    if (held.status !== 'pending')
      throw new Error('That was already answered.');
    return held;
  }

  async approve(
    id: string,
    include: string[],
    edits: Record<string, string>,
  ): Promise<void> {
    const held = this.#pending(id);
    const wanted = new Set(include);
    const chosen = held.items.filter(item => wanted.has(item.key));
    if (!chosen.length) throw new Error('Pick at least one.');
    const carry = this.#carry[held.action];
    if (!carry) throw new Error(`Nothing can carry out ${held.action}.`);
    const permissions = this.#files.permissions(held.agentId);
    for (const item of chosen) {
      const action = held.args[item.key]?.$action as ActionId;
      if (accessTo(permissions, action) === 'deny')
        throw new Error('This agent is no longer allowed to do that.');
      const edited = edits[item.key];
      if (edited === undefined) continue;
      if (!item.editable) throw new Error('That can’t be edited.');
      if (!edited.trim()) throw new Error('The message is empty.');
      item.body = edited;
    }
    for (const item of held.items)
      if (!wanted.has(item.key)) item.status = 'skipped';
    held.status = 'executing';
    held.decidedAt = this.#clock.now();
    // Saved before anything happens, so a crash can never cause a second try.
    this.#save(held);
    for (const item of chosen) {
      try {
        await carry(held.args[item.key] ?? {}, item.body);
        item.status = 'done';
      } catch (error) {
        item.status = 'failed';
        item.error = error instanceof Error ? error.message : String(error);
      }
      this.#save(held);
    }
    held.status = chosen.some(item => item.status === 'failed')
      ? 'failed'
      : 'done';
    this.#save(held);
    this.#tellSoon();
  }

  decline(id: string) {
    const held = this.#pending(id);
    held.status = 'declined';
    held.decidedAt = this.#clock.now();
    this.#save(held);
    this.#tellSoon();
  }

  expire() {
    const now = this.#clock.now();
    for (const held of this.#store.heldWithStatus('pending'))
      if (held.expiresAt <= now) this.#save({ ...held, status: 'expired' });
  }

  #save(held: HeldRecord) {
    this.#store.saveHeld(held);
    this.#changed();
  }

  /** Several answers in a row reach the agent as one message. */
  #tellSoon() {
    this.#cancelTell?.();
    this.#cancelTell = this.#clock.after(TELL_AFTER, () => {
      const news = Map.groupBy(this.#store.untold(), held => held.agentId);
      for (const [agentId, decided] of news) {
        for (const held of decided)
          this.#store.saveHeld({ ...held, told: true });
        this.#tell(agentId, decided.map(outcome).join('\n'));
      }
    });
  }

  close() {
    this.#cancelTell?.();
  }
}

function outcome(held: HeldRecord): string {
  const what = `"${held.title}"`;
  if (held.status === 'declined')
    return `The user said "not now" to ${what}. Leave it unless they bring it up.`;
  if (held.status === 'uncertain')
    return `${what} was interrupted. It may have happened. Don't try it again.`;
  const lines = held.items.map(item => {
    if (item.status === 'skipped') return `- ${item.label}: left out`;
    if (item.status === 'failed')
      return `- ${item.label}: failed (${item.error ?? 'unknown'})`;
    return `- ${item.label}: done`;
  });
  return `The user approved ${what}.\n${lines.join('\n')}`;
}
