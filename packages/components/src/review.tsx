import { UnstyledButton } from '@mantine/core';
import { Field, TextArea, Button, Buttons } from './ui.tsx';
import type { AgentIconValue } from '@nightwatch/shared';
import type {
  FormValues,
  HeldAction,
  HeldItem,
  NextChoice,
  Plan,
} from '@nightwatch/shared';
import { useId, useState, type ReactNode } from 'react';
import { EmailByline, EmailRows, type DrawEmail } from './emails.tsx';
import { Changes, EventMove, FiledBody } from './filed.tsx';
import { AgentIcon, Chevron } from './icons.tsx';

export interface Decision {
  include: string[];
  edits: Record<string, string>;
}

export interface ReviewItemProps {
  held: HeldAction;
  icon: AgentIconValue;
  /** The agent's name. */
  agent?: string | undefined;
  open: boolean;
  onToggle: () => void;
  onApprove: (decision: Decision) => void;
  onDecline: (answer?: string) => void;
  /** The user's answer to something an agent told or asked them. */
  onAnswer: (answer: string, button?: string) => void;
  /** What the user filled in, when several things were asked. */
  onFill: (values: FormValues) => void;
  /** Archives the emails it is about. */
  onArchive?: (() => void) | undefined;
  /** Goes to the agent's chat, when this isn't it. */
  onOpenAgent?: (() => void) | undefined;
  /** Draws what an agent wrote. */
  drawText?: ((text: string) => ReactNode) | undefined;
  /** Draws an email as its sender made it. */
  drawEmail?: DrawEmail;
  drawAgent?: (item: HeldItem) => ReactNode;
  drawPage?: ((pageId: string) => ReactNode) | undefined;
  onOpenPage?: ((pageId: string) => void) | undefined;
  /** The answer to whether it needs asking next time. */
  onNext: (choice: NextChoice | 'ask') => void;
  /** Why the last try didn't work. */
  problem?: string | undefined;
  busy?: boolean;
  /** What the user can call it by. */
  number?: number | undefined;
  /** The user is talking about this one. */
  current?: boolean;
  /** Puts it off until tomorrow. */
  onLater?: (() => void) | undefined;
}

/** What the row says on the right, once it has been answered. */
export function resultText(held: HeldAction): string {
  const filed = held.action === 'filed';
  if (held.answer && ['done', 'declined'].includes(held.status))
    return held.answer;
  const done = held.items.filter(item => item.status === 'done').length;
  const failed = held.items.filter(item => item.status === 'failed').length;
  switch (held.status) {
    case 'pending':
      return held.reason;
    case 'executing':
      return 'Working on it';
    case 'declined':
      if (held.component === 'reminder') return 'Done';
      return ['update', 'page'].includes(held.component)
        ? 'Dismissed'
        : 'Not now';
    case 'uncertain':
      return filed ? 'Interrupted' : 'Interrupted, check Sent';
    case 'failed':
      return done ? `${done} done, ${failed} didn’t work` : 'Didn’t work';
    case 'cleared':
      return held.cleared?.why ?? '';
    case 'replaced':
      return 'Replaced';
    default:
      if (held.items.length === 1) return held.verb.past;
      return `${done} ${held.verb.past.toLowerCase()}`;
  }
}

/** A reason longer than this gets its own line once the item is open. */
const LONG_REASON = 44;

/**
 * One thing that needs the user. The app draws the title, the reason and the
 * buttons, so an agent can't fake them. The middle is one of the components.
 */
export function ReviewItem(props: ReviewItemProps) {
  const { held, icon, open, onToggle, onApprove, onDecline, onNext, onAnswer } =
    props;
  const { problem, busy, drawEmail, agent, onOpenAgent, drawText } = props;
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const waiting = held.status === 'pending';
  const long = held.reason.length > LONG_REASON;
  const why = held.reason && (!waiting || long) && (
    <p className="nw-why">{held.reason}</p>
  );
  const archived = held.status === 'done' && held.answer === 'Archived';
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
  // A changed message takes the place of the old one, and of its buttons.
  const { reply } = (waiting && held.plan) || {};
  const changed =
    reply?.does === 'approve' && Object.keys(reply.edits).length > 0;
  const showsBody = open && !changed;
  return (
    <div
      className="nw-item"
      data-open={open}
      data-status={held.status}
      data-current={props.current}
    >
      <UnstyledButton
        type="button"
        className="nw-item-row"
        aria-expanded={open}
        onClick={onToggle}
      >
        <AgentIcon icon={icon} />
        <span className="nw-item-title">{held.title}</span>
        {!(open && waiting && long) && (
          <span className="nw-item-result">{resultText(held)}</span>
        )}
        <Chevron open={open} />
        {props.number !== undefined && (
          <span className="nw-item-number">{props.number}</span>
        )}
      </UnstyledButton>
      {waiting && held.plan && <Planned held={held} plan={held.plan} />}
      {showsBody && held.action === 'filed' && (
        <div className="nw-item-body">
          {why}
          {held.answerButton && (
            <p className="nw-why">You chose “{held.answerButton}”.</p>
          )}
          <FiledBody
            held={held}
            busy={busy}
            agent={agent}
            drawEmail={drawEmail}
            onArchive={props.onArchive}
            onAnswer={onAnswer}
            onFill={props.onFill}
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
      {showsBody && held.action !== 'filed' && (
        <form
          className="nw-item-body"
          onSubmit={event => {
            event.preventDefault();
            if (waiting && !busy && count)
              onApprove({ include: chosen.map(item => item.key), edits });
          }}
        >
          {why}
          {held.event && only ? (
            <>
              <EventMove event={held.event} />
              {only.detail && <div className="nw-note">{only.detail}</div>}
            </>
          ) : single && only.proposedAgent && props.drawAgent ? (
            props.drawAgent(only)
          ) : single ? (
            <Message
              item={only}
              toPerson={held.connection === 'gmail'}
              text={waiting ? (edits[only.key] ?? only.body) : only.body}
              editing={waiting && editing === only.key}
              draft={!waiting && only.status !== 'done'}
              archived={archived}
              drawEmail={drawEmail}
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
              {single && only.answers && (
                <Button disabled={busy} onClick={props.onArchive}>
                  Archive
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
      {showsBody && waiting && props.onLater && (
        <div className="nw-item-later">
          <Button kind="quiet" disabled={busy} onClick={props.onLater}>
            Remind me tomorrow
          </Button>
        </div>
      )}
      {held.action === 'filed' &&
        (held.status === 'executing' || held.result) && (
          <div className="nw-item-body nw-outcome" role="status">
            {held.status === 'executing' ? (
              <p>
                {agent ?? 'The agent'} is on it. What it finds will show up
                here.
              </p>
            ) : (
              (drawText?.(held.result ?? '') ?? <p>{held.result}</p>)
            )}
            {onOpenAgent && (
              <UnstyledButton
                type="button"
                className="nw-link"
                onClick={onOpenAgent}
              >
                Open {agent}
              </UnstyledButton>
            )}
          </div>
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

/** What the user's words will do, and the exact message if they changed it. */
function Planned({ held, plan }: { held: HeldAction; plan: Plan }) {
  const { reply, says } = plan;
  const edits = reply?.does === 'approve' ? Object.entries(reply.edits) : [];
  return (
    <div className="nw-item-plan" data-unclear={reply === null}>
      <div>{reply ? `Will do: ${says}` : says}</div>
      {edits.map(([key, text]) => (
        <div key={key} className="nw-well nw-message">
          <div className="nw-muted">
            To {held.items.find(item => item.key === key)?.label}
          </div>
          <div className="nw-text">{text}</div>
        </div>
      ))}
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
            <Field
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
        <Button kind="allow" type="submit" disabled={busy}>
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
  label: string;
  text: string;
  onChange: (text: string) => void;
}) {
  return (
    <TextArea
      className="nw-editor"
      aria-label={props.label}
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
  draft: boolean;
  archived: boolean;
  drawEmail?: ReviewItemProps['drawEmail'];
}) {
  const { item, text, editing, toPerson, draft, archived } = props;
  return (
    <>
      {item.answers && item.source && (
        <EmailRows
          emails={[item.source]}
          drawEmail={props.drawEmail}
          archived={archived}
        />
      )}
      <div className="nw-well nw-message">
        <div className="nw-muted">
          {toPerson
            ? `${draft ? 'Draft to' : 'To'} ${item.label}`
            : item.detail}
        </div>
        {editing ? (
          <Editor
            label={
              toPerson ? `Message to ${item.label}` : item.detail || item.label
            }
            text={text}
            onChange={props.onChange}
          />
        ) : item.before === undefined ? (
          <div className="nw-text">{text}</div>
        ) : (
          <div className="nw-text nw-changes">
            <Changes before={item.before} after={text} />
          </div>
        )}
      </div>
    </>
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
  const waiting = held.status === 'pending';
  const [viewing, setViewing] = useState<string | null>(null);
  return (
    <div
      className="nw-well nw-batch"
      data-reviewing={waiting}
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
        const text = waiting ? (edits[item.key] ?? item.body) : item.body;
        const result =
          item.status === 'done'
            ? held.verb.past
            : item.status === 'failed'
              ? 'Didn’t work'
              : item.status === 'skipped'
                ? 'Skipped'
                : held.status === 'uncertain'
                  ? 'Outcome unknown'
                  : '';
        return (
          <div key={item.key} className="nw-batch-item">
            <div className="nw-batch-row">
              {waiting && (
                <Field
                  type="checkbox"
                  aria-label={`Include ${item.label}`}
                  checked={!left.has(item.key)}
                  onChange={() => {
                    onTick(item.key);
                  }}
                />
              )}
              <UnstyledButton
                type="button"
                aria-expanded={open}
                onClick={() => {
                  setViewing(open ? null : item.key);
                }}
              >
                <span className="nw-grow">
                  <span className="nw-line">{item.label}</span>
                  {/* A reply has yet to be sent. The email it answers is inside. */}
                  <EmailByline
                    date={item.email && item.source ? item.source.date : ''}
                  >
                    {item.detail}
                    {text === item.body ? '' : ', edited'}
                  </EmailByline>
                </span>
                {!waiting && result && (
                  <span className="nw-muted">{result}</span>
                )}
                <Chevron open={open} />
              </UnstyledButton>
            </div>
            {open && (
              <div className="nw-batch-text">
                {waiting && editing === item.key ? (
                  <Editor
                    label={`Message to ${item.label}`}
                    text={text}
                    onChange={next => {
                      onChange(item.key, next);
                    }}
                  />
                ) : item.email && item.source && drawEmail ? (
                  drawEmail(
                    item.source,
                    held.action === 'gmail.archive' && item.status === 'done',
                  )
                ) : (
                  <div className="nw-text">{text}</div>
                )}
                {item.answers && item.source && (
                  <EmailRows
                    emails={[item.source]}
                    drawEmail={drawEmail}
                    archived={
                      held.status === 'done' && held.answer === 'Archived'
                    }
                  />
                )}
                {item.editable && waiting && (
                  <UnstyledButton
                    type="button"
                    className="nw-link"
                    onClick={() => {
                      onEdit(editing === item.key ? null : item.key);
                    }}
                  >
                    {editing === item.key ? 'Done' : 'Edit'}
                  </UnstyledButton>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
