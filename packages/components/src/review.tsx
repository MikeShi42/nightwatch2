import type { HeldAction, HeldItem, NextChoice } from '@nightwatch/shared';
import { useId, useState, type ReactNode } from 'react';
import { Changes, EventMove, FiledBody } from './filed.tsx';
import { AgentIcon, Chevron } from './icons.tsx';
import { Button, Buttons } from './ui.tsx';

export interface Decision {
  include: string[];
  edits: Record<string, string>;
}

export interface ReviewItemProps {
  held: HeldAction;
  icon: string;
  open: boolean;
  onToggle: () => void;
  onApprove: (decision: Decision) => void;
  onDecline: (answer?: string) => void;
  /** The user's answer to something an agent told or asked them. */
  onAnswer: (answer: string, button?: string) => void;
  /** Draws an email as its sender made it. */
  drawEmail?: (id: string, text: string) => ReactNode;
  drawPage?: ((pageId: string) => ReactNode) | undefined;
  onOpenPage?: ((pageId: string) => void) | undefined;
  /** The answer to whether it needs asking next time. */
  onNext: (choice: NextChoice | 'ask') => void;
  /** Why the last try didn't work. */
  problem?: string | undefined;
  busy?: boolean;
}

/** What the row says on the right, once it has been answered. */
export function resultText(held: HeldAction): string {
  if (held.answer && held.status !== 'pending') return held.answer;
  const done = held.items.filter(item => item.status === 'done').length;
  const failed = held.items.filter(item => item.status === 'failed').length;
  switch (held.status) {
    case 'pending':
      return held.reason;
    case 'executing':
      return 'Working on it';
    case 'declined':
      return 'Not now';
    case 'uncertain':
      return 'Interrupted, check Sent';
    case 'failed':
      return done ? `${done} done, ${failed} didn’t work` : 'Didn’t work';
    case 'expired':
      return 'No longer matters';
    default:
      if (held.items.length === 1) return held.verb.past;
      return `${done} ${held.verb.past.toLowerCase()}`;
  }
}

/**
 * One thing that needs the user. The app draws the title, the reason and the
 * buttons, so an agent can't fake them. The middle is one of the components.
 */
export function ReviewItem(props: ReviewItemProps) {
  const { held, icon, open, onToggle, onApprove, onDecline, onNext, onAnswer } =
    props;
  const { problem, busy, drawEmail } = props;
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const waiting = held.status === 'pending';
  const shown = open && (waiting || held.status === 'failed');
  const chosen = held.items.filter(item => !left.has(item.key));
  const [only] = held.items;
  const single = held.component !== 'batch' && held.items.length < 2 && only;
  const count = chosen.length;
  const verb =
    held.items.length === 1
      ? held.verb.one
      : count === 0
        ? 'Pick at least one'
        : held.component === 'batch'
          ? `${held.verb.many} ${count}`
          : count === 1
            ? held.verb.one
            : `Send ${count} replies`;
  const edit = (key: string, text: string) => {
    setEdits(before => ({ ...before, [key]: text }));
  };
  const toggle = (key: string) => {
    const next = new Set(left);
    if (!next.delete(key)) next.add(key);
    setLeft(next);
  };
  return (
    <div className="nw-item" data-open={shown} data-status={held.status}>
      <button
        type="button"
        className="nw-item-row"
        aria-expanded={shown}
        onClick={onToggle}
      >
        <AgentIcon icon={icon} />
        <span className="nw-item-title">{held.title}</span>
        <span className="nw-item-result">{resultText(held)}</span>
      </button>
      {shown && held.action === 'filed' && (
        <div className="nw-item-body">
          <FiledBody
            held={held}
            busy={busy}
            onAnswer={onAnswer}
            drawPage={props.drawPage}
            onOpenPage={props.onOpenPage}
            onDecline={() => {
              onDecline();
            }}
          />
          {problem && (
            <p className="nw-problem" role="alert">
              {problem}
            </p>
          )}
        </div>
      )}
      {shown && held.action !== 'filed' && (
        <form
          className="nw-item-body"
          onSubmit={event => {
            event.preventDefault();
            if (count)
              onApprove({ include: chosen.map(item => item.key), edits });
          }}
        >
          {held.event && only ? (
            <>
              <EventMove event={held.event} />
              {only.detail && <div className="nw-note">{only.detail}</div>}
            </>
          ) : single ? (
            <Message
              item={only}
              toPerson={held.connection === 'gmail'}
              text={edits[only.key] ?? only.body}
              editing={editing === only.key}
              onChange={text => {
                edit(only.key, text);
              }}
            />
          ) : (
            <Batch
              held={held}
              left={left}
              edits={edits}
              editing={editing}
              onTick={toggle}
              onChange={edit}
              onEdit={setEditing}
              drawEmail={drawEmail}
            />
          )}
          {(problem ?? held.items.find(item => item.error)?.error) && (
            <p className="nw-problem" role="alert">
              {problem ?? held.items.find(item => item.error)?.error}
            </p>
          )}
          {waiting && (
            <Buttons>
              <Button
                kind="main"
                type="submit"
                disabled={!count || busy}
                data-approve
              >
                {verb}
              </Button>
              {single && only.editable && (
                <Button
                  onClick={() => {
                    setEditing(editing ? null : only.key);
                  }}
                >
                  {editing ? 'Done' : 'Edit'}
                </Button>
              )}
              {held.items.length > 1 && (
                <Button
                  onClick={() => {
                    setLeft(
                      left.size
                        ? new Set()
                        : new Set(held.items.map(item => item.key)),
                    );
                  }}
                >
                  {left.size ? 'Select all' : 'Select none'}
                </Button>
              )}
              {held.other && (
                <Button
                  disabled={busy}
                  onClick={() => {
                    onDecline(held.other);
                  }}
                >
                  {held.other}
                </Button>
              )}
              <Button
                kind="quiet"
                disabled={busy}
                onClick={() => {
                  onDecline();
                }}
              >
                Not now
              </Button>
            </Buttons>
          )}
        </form>
      )}
      {held.next && (
        <NextTime
          next={held.next}
          busy={busy}
          problem={problem}
          onAnswer={onNext}
        />
      )}
    </div>
  );
}

/** Whether to ask again. The app checks the choice from then on. */
function NextTime(props: {
  next: NonNullable<HeldAction['next']>;
  busy: boolean | undefined;
  problem: string | undefined;
  onAnswer: (choice: NextChoice | 'ask') => void;
}) {
  const { next, busy, problem, onAnswer } = props;
  const [picked, setPicked] = useState(next.options[0]?.choice ?? 'always');
  const name = useId();
  return (
    <form
      className="nw-item-body nw-next"
      onSubmit={event => {
        event.preventDefault();
        onAnswer(picked);
      }}
    >
      <fieldset>
        <legend>{next.title}</legend>
        {next.options.map(({ choice, label }) => (
          <label key={choice}>
            <input
              type="radio"
              name={name}
              checked={picked === choice}
              onChange={() => {
                setPicked(choice);
              }}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
      <Buttons>
        <Button kind="main" type="submit" disabled={busy}>
          Allow
        </Button>
        <Button
          disabled={busy}
          onClick={() => {
            onAnswer('ask');
          }}
        >
          Keep asking me
        </Button>
      </Buttons>
    </form>
  );
}

function Editor(props: {
  item: HeldItem;
  text: string;
  onChange: (text: string) => void;
}) {
  return (
    <textarea
      className="nw-editor"
      aria-label={`Message to ${props.item.label}`}
      value={props.text}
      rows={5}
      autoFocus
      onChange={event => {
        props.onChange(event.target.value);
      }}
    />
  );
}

/** One message, exactly as it will go out. */
export function Message(props: {
  item: HeldItem;
  text: string;
  editing: boolean;
  onChange: (text: string) => void;
  /** Whether it goes to someone, or changes something in Nightwatch. */
  toPerson: boolean;
}) {
  const { item, text, editing, toPerson } = props;
  return (
    <div className="nw-well nw-message">
      <div className="nw-muted">
        {toPerson ? `To ${item.label}` : item.detail}
      </div>
      {editing ? (
        <Editor {...props} />
      ) : item.before === undefined ? (
        <div className="nw-text">{text}</div>
      ) : (
        <div className="nw-text nw-changes">
          <Changes before={item.before} after={text} />
        </div>
      )}
    </div>
  );
}

/** Many of the same thing. Each can be opened, left out, and edited. */
export function Batch(props: {
  held: HeldAction;
  left: ReadonlySet<string>;
  edits: Record<string, string>;
  editing: string | null;
  onTick: (key: string) => void;
  onChange: (key: string, text: string) => void;
  onEdit: (key: string | null) => void;
  drawEmail?: ReviewItemProps['drawEmail'];
}) {
  const { held, left, edits, editing, onTick, onChange, onEdit, drawEmail } =
    props;
  const [viewing, setViewing] = useState<string | null>(null);
  return (
    <div
      className="nw-well nw-batch"
      role="group"
      aria-label={
        held.connection === 'calendar'
          ? 'Invites'
          : held.component === 'batch'
            ? 'Emails'
            : 'Replies'
      }
    >
      {held.items.map(item => {
        const open = viewing === item.key;
        const text = edits[item.key] ?? item.body;
        return (
          <div key={item.key} className="nw-batch-item">
            <div className="nw-batch-row">
              <input
                type="checkbox"
                aria-label={`Include ${item.label}`}
                checked={!left.has(item.key)}
                disabled={held.status !== 'pending'}
                onChange={() => {
                  onTick(item.key);
                }}
              />
              <button
                type="button"
                aria-expanded={open}
                onClick={() => {
                  setViewing(open ? null : item.key);
                }}
              >
                <span className="nw-grow">
                  <span className="nw-line">{item.label}</span>
                  <span className="nw-line nw-muted">
                    {item.detail}
                    {text === item.body ? '' : ', edited'}
                  </span>
                </span>
                <Chevron open={open} />
              </button>
            </div>
            {open && (
              <div className="nw-batch-text">
                {editing === item.key ? (
                  <Editor
                    item={item}
                    text={text}
                    onChange={next => {
                      onChange(item.key, next);
                    }}
                  />
                ) : item.email && drawEmail ? (
                  drawEmail(item.email, text)
                ) : (
                  <div className="nw-text">{text}</div>
                )}
                {item.editable && held.status === 'pending' && (
                  <button
                    type="button"
                    className="nw-link"
                    onClick={() => {
                      onEdit(editing === item.key ? null : item.key);
                    }}
                  >
                    {editing === item.key ? 'Done' : 'Edit'}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
