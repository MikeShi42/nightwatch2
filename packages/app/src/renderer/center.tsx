import { UnstyledButton } from '@mantine/core';
import { Button, Buttons, Chevron } from '@nightwatch/components';
import { plural, type AppState, type HeldAction } from '@nightwatch/shared';
import { useState, type Dispatch, type SetStateAction } from 'react';
import {
  inSections,
  isOpen,
  type Grouping,
  type Section,
} from './open-items.ts';
import { KeyHints, ReviewItems } from './review-list.tsx';
import { call } from './store.ts';
import { useAction } from './use-action.ts';

const groupings = [
  ['agent', 'By agent'],
  ['urgency', 'By urgency'],
] as const;

/** What is open now, beside the chat. Main has everyone's. */
export function Center({
  chat,
  state,
  items,
  sections,
  inChat,
  cleared,
  numbers,
  grouping,
  onGrouping,
  picked,
  setPicked,
  about,
  onClose,
}: {
  chat: string;
  state: AppState;
  items: HeldAction[];
  /** The open ones, as they are numbered. */
  sections: Section[];
  /** Whether the chat next to it shows this item too. */
  inChat: (held: HeldAction) => boolean;
  cleared: HeldAction[];
  numbers: string[];
  grouping: Grouping | null;
  onGrouping: (by: Grouping) => void;
  picked: string | null | undefined;
  setPicked: Dispatch<SetStateAction<string | null | undefined>>;
  /** The item the message box is about. */
  about: string | null;
  onClose: (() => void) | undefined;
}) {
  const needs = items.filter(held => isOpen(held) && held.needsYou).length;
  const settled = items.filter(({ status }) => status !== 'pending');
  // These still have something to say or to ask.
  const talking = settled.filter(
    held =>
      !inChat(held) &&
      (held.next ??
        held.result ??
        ['executing', 'failed', 'uncertain'].includes(held.status)),
  );
  const handled = settled.filter(held => !talking.includes(held));
  const later = items.filter(
    ({ status, later: until }) => status === 'pending' && until !== undefined,
  );
  const shown = [
    ...sections,
    ...inSections(talking, state).map(each => ({
      ...each,
      title: 'Just answered',
    })),
  ];
  return (
    <aside className="center" aria-label="Open items">
      <header>
        <h2>
          {needs === 1
            ? '1 needs you'
            : needs
              ? `${needs} need you`
              : 'Nothing needs you'}
        </h2>
        {onClose && <Button onClick={onClose}>Close</Button>}
      </header>
      {grouping && (
        <div className="center-by" role="group" aria-label="Group items">
          {groupings.map(([by, label]) => (
            <Button
              key={by}
              aria-pressed={grouping === by}
              onClick={() => {
                onGrouping(by);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
      <div className="center-items">
        {cleared.length > 0 && <ClearedItems items={cleared} />}
        {shown.length > 0 ? (
          <ReviewItems
            sections={shown}
            state={state}
            numbers={numbers}
            picked={picked}
            setPicked={setPicked}
            about={about}
            {...(chat === 'main' ? {} : { within: chat })}
          />
        ) : (
          <p className="nw-muted">Nothing is open. New items show up here.</p>
        )}
        {later.length > 0 && (
          <Folded title={`Tomorrow, ${later.length}`}>
            {later.map(held => (
              <PutBack key={held.id} held={held} why={held.reason} />
            ))}
          </Folded>
        )}
        {handled.length > 0 && (
          <Folded title={`Handled, ${handled.length}`}>
            <ReviewItems
              list="handled"
              sections={[
                {
                  title: null,
                  items: inSections(handled, state).flatMap(
                    section => section.items,
                  ),
                },
              ]}
              state={state}
              {...(chat === 'main' ? {} : { within: chat })}
            />
          </Folded>
        )}
        {sections.length > 0 && <KeyHints />}
      </div>
    </aside>
  );
}

function Folded({
  title,
  quiet = false,
  children,
}: {
  title: string;
  quiet?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="center-fold" data-quiet={quiet}>
      <UnstyledButton
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <span className="nw-grow">{title}</span>
        <Chevron open={open} />
      </UnstyledButton>
      {open && children}
    </section>
  );
}

/** Nothing leaves the list without a word, but a small one. */
function ClearedItems({ items }: { items: HeldAction[] }) {
  const { busy, problem, act } = useAction();
  return (
    <Folded title={`Cleared ${items.length} for you`} quiet>
      {items.map(held => (
        <PutBack key={held.id} held={held} why={held.cleared?.why ?? ''} />
      ))}
      <Buttons>
        <Button
          disabled={busy}
          onClick={() => {
            act(() =>
              call('sawCleared', { heldIds: items.map(({ id }) => id) }),
            );
          }}
        >
          Got it
        </Button>
      </Buttons>
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </Folded>
  );
}

function PutBack({ held, why }: { held: HeldAction; why: string }) {
  const { busy, problem, act } = useAction();
  return (
    <div className="center-back">
      <div className="nw-grow">
        <div>{held.title}</div>
        <div className="nw-muted">{problem ?? why}</div>
      </div>
      <Button
        aria-label={`Put back ${held.title}`}
        disabled={busy}
        onClick={() => {
          act(() => call('restoreItem', { heldId: held.id }));
        }}
      >
        Put back
      </Button>
    </div>
  );
}

/** What the user said so far, and the one press that makes it happen. */
export function PlanBar({
  open,
  notes,
  onSendNotes,
  onReset,
}: {
  open: HeldAction[];
  /** How many items the user has spoken about, one at a time. */
  notes: number;
  onSendNotes: () => void;
  onReset: () => void;
}) {
  const { busy, problem, act } = useAction();
  const planned = open.filter(({ plan }) => plan);
  const ready = planned.filter(({ plan }) => plan?.reply);
  const unclear = planned.length - ready.length;
  if (!planned.length && !notes) return null;
  const ids = (items: HeldAction[]) => items.map(({ id }) => id);
  return (
    <div className="plan-bar">
      <div className="nw-grow" role="status">
        <strong>
          {notes
            ? `${plural(notes, 'reply', 'replies')} so far`
            : ready.length
              ? `${ready.length} ready`
              : 'Nothing is ready yet'}
        </strong>
        <div className="nw-muted">
          {[
            unclear > 0 &&
              `${unclear} ${unclear === 1 ? 'needs' : 'need'} an answer first.`,
            notes
              ? 'Carry on, or send them now.'
              : ready.length > 0 && 'Nothing happens until you press Do.',
          ]
            .filter(Boolean)
            .join(' ')}
        </div>
        {problem && (
          <p className="nw-problem" role="alert">
            {problem}
          </p>
        )}
      </div>
      <Button
        disabled={busy}
        onClick={() => {
          onReset();
          if (planned.length)
            act(() => call('dropPlans', { heldIds: ids(planned) }));
        }}
      >
        Start over
      </Button>
      {notes ? (
        <Button kind="main" onClick={onSendNotes}>
          Send {notes === 1 ? 'it' : `all ${notes}`}
        </Button>
      ) : (
        ready.length > 0 && (
          <Button
            kind="main"
            disabled={busy}
            onClick={() => {
              act(() => call('doPlans', { heldIds: ids(ready) }));
            }}
          >
            Do {ready.length === 1 ? 'it' : `all ${ready.length}`}
          </Button>
        )
      )}
    </div>
  );
}
