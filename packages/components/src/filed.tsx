import { UnstyledButton } from '@mantine/core';
import { Field, Button, Buttons, Card, Fact, Well } from './ui.tsx';
import type { AgentIconValue } from '@nightwatch/shared';
import type { FormValues, HeldAction } from '@nightwatch/shared';
import { useId, useState, type ReactNode } from 'react';
import { EmailRows, type DrawEmail } from './emails.tsx';
import { FormBody } from './form.tsx';
import { ExternalLinkIcon } from './icons.tsx';

interface FiledProps {
  held: HeldAction;
  busy: boolean | undefined;
  onAnswer: (answer: string, button?: string) => void;
  /** The user filled in what was asked. */
  onFill?: ((values: FormValues) => void) | undefined;
  onDecline: () => void;
  onArchive?: (() => void) | undefined;
  /** The agent's name, to say who does what. */
  agent?: string | undefined;
  drawEmail?: DrawEmail | undefined;
  /** Draws a page the agent made. */
  drawPage?: ((pageId: string) => ReactNode) | undefined;
  onOpenPage?: ((pageId: string) => void) | undefined;
}

const canAnswer = ({ status }: HeldAction) =>
  status === 'pending' || status === 'failed';

/** The middle and the buttons of whatever an agent wants to tell or ask. */
export function FiledBody(props: FiledProps) {
  switch (props.held.component) {
    case 'choice':
      return <Choice {...props} />;
    case 'question':
      return <Question {...props} />;
    case 'form':
      return (
        <FormBody
          held={props.held}
          open={canAnswer(props.held)}
          busy={props.busy}
          onFill={values => props.onFill?.(values)}
          onDecline={props.onDecline}
        />
      );
    case 'reminder':
      return <Reminder {...props} />;
    case 'problem':
      return <Problem {...props} />;
    case 'page':
      return <CustomPage {...props} />;
    default:
      return <Update {...props} />;
  }
}

/** The user does this one, so pressing it starts no work. */
function Reminder({ held, busy, onDecline }: FiledProps) {
  if (!canAnswer(held)) return null;
  return (
    <Buttons>
      <Button kind="main" disabled={busy} data-approve onClick={onDecline}>
        Mark done
      </Button>
    </Buttons>
  );
}

function Update(props: FiledProps) {
  const { held, busy, onAnswer, onArchive, onDecline, drawEmail } = props;
  const { rows, link, other, does, emails } = held;
  const answerable = canAnswer(held);
  const archive = held.status === 'pending' && emails;
  const more = link ?? other;
  // One look for the whole list, so its names and values stay lined up.
  const sentences = rows?.some(({ value }) => value.length > 40);
  return (
    <>
      {rows && (
        <Well>
          {rows.map(({ name, value }) => (
            <Fact key={name} name={name} value={value} stacked={sentences} />
          ))}
        </Well>
      )}
      {emails && (
        <EmailRows
          emails={emails}
          drawEmail={drawEmail}
          archived={
            held.status === 'done' && held.answer === 'Archived' && !held.result
          }
        />
      )}
      {(link || answerable) && (
        <Buttons>
          {link && (
            <a
              className={`nw-button nw-update-link ${answerable ? 'nw-main' : 'nw-plain'}`}
              href={link.url}
              title={link.url}
              aria-description="Opens in your browser"
              target="_blank"
              rel="noreferrer"
              data-approve={answerable || undefined}
              onClick={
                answerable
                  ? () => {
                      onAnswer('Opened');
                    }
                  : undefined
              }
            >
              <span>
                {link.label.endsWith('…') ? 'Open in browser' : link.label}
              </span>
              <ExternalLinkIcon />
            </a>
          )}
          {answerable && other && (
            <Button
              kind={link ? 'plain' : 'main'}
              disabled={busy}
              data-approve={link ? undefined : true}
              onClick={() => {
                onAnswer(other);
              }}
            >
              {other}
            </Button>
          )}
          {archive && (
            <Button
              kind={more ? 'plain' : 'main'}
              disabled={busy}
              data-approve={more ? undefined : true}
              onClick={onArchive}
            >
              {archive.length === 1 ? 'Archive' : `Archive ${archive.length}`}
            </Button>
          )}
          {answerable && (
            <Button kind="quiet" disabled={busy} onClick={onDecline}>
              Dismiss
            </Button>
          )}
          {link && (
            // The agent wrote the label, so the app says where it goes.
            <span className="nw-host">{new URL(link.url).host}</span>
          )}
        </Buttons>
      )}
      {answerable && other && does && (
        <p className="nw-does">
          “{other}”: {props.agent ?? 'The agent'} will {does}
        </p>
      )}
    </>
  );
}

/** A look at the page. The whole of it opens where the agent is. */
function CustomPage({
  held,
  busy,
  onAnswer,
  onDecline,
  drawPage,
  onOpenPage,
}: FiledProps) {
  const { pageId = '' } = held;
  const drawn = drawPage?.(pageId);
  const answerable = canAnswer(held);
  return (
    <>
      {drawn && <Well>{drawn}</Well>}
      <Buttons>
        <Button
          kind={answerable ? 'main' : 'plain'}
          disabled={busy}
          data-approve={answerable || undefined}
          onClick={() => {
            if (answerable) onAnswer('Opened');
            onOpenPage?.(pageId);
          }}
        >
          Open
        </Button>
        {answerable && (
          <Button kind="quiet" disabled={busy} onClick={onDecline}>
            Dismiss
          </Button>
        )}
      </Buttons>
    </>
  );
}

function Question({ held, busy, onAnswer }: FiledProps) {
  if (!canAnswer(held)) return <ChoiceOptions held={held} />;
  return (
    <div className="nw-buttons" role="group" aria-label="Answers">
      {held.options?.map(({ name }) => (
        <UnstyledButton
          type="button"
          key={name}
          className="nw-chip"
          disabled={busy}
          onClick={() => {
            onAnswer(name);
          }}
        >
          {name}
        </UnstyledButton>
      ))}
    </div>
  );
}

function Choice({ held, busy, onAnswer, onDecline }: FiledProps) {
  const { options = [], verb, other } = held;
  const [picked, setPicked] = useState(options[0]?.name ?? '');
  if (!canAnswer(held)) return <ChoiceOptions held={held} />;
  return (
    <>
      <ChoiceOptions held={held} picked={picked} onPick={setPicked} />
      <Buttons>
        <Button
          kind="main"
          disabled={busy}
          data-approve
          onClick={() => {
            onAnswer(picked, verb.one);
          }}
        >
          {verb.one}
        </Button>
        {other && (
          <Button
            disabled={busy}
            onClick={() => {
              onAnswer(picked, other);
            }}
          >
            {other}
          </Button>
        )}
        <Button kind="quiet" disabled={busy} onClick={onDecline}>
          Not now
        </Button>
      </Buttons>
    </>
  );
}

function ChoiceOptions({
  held,
  picked,
  onPick,
}: {
  held: HeldAction;
  picked?: string;
  onPick?: (name: string) => void;
}) {
  const name = useId();
  const Row = onPick ? 'label' : 'div';
  return (
    <div
      className="nw-options"
      role={onPick ? 'radiogroup' : 'group'}
      aria-label={held.title}
    >
      {held.options?.map(option => (
        <Row key={option.name} className="nw-option">
          {onPick && (
            <Field
              type="radio"
              name={name}
              checked={picked === option.name}
              onChange={() => {
                onPick(option.name);
              }}
            />
          )}
          <span className="nw-grow">
            <span className="nw-medium">{option.name}</span>
            {option.detail && <span className="nw-muted">{option.detail}</span>}
          </span>
          {option.value && (
            <span className="nw-option-value nw-medium">{option.value}</span>
          )}
        </Row>
      ))}
    </div>
  );
}

function Problem({ held, busy, onAnswer, onDecline }: FiledProps) {
  if (!canAnswer(held)) return null;
  return (
    <Buttons>
      <Button
        kind="main"
        disabled={busy}
        data-approve
        onClick={() => {
          onAnswer(held.verb.one);
        }}
      >
        {held.verb.one}
      </Button>
      <Button kind="quiet" disabled={busy} onClick={onDecline}>
        Leave it
      </Button>
    </Buttons>
  );
}

/** An idea from Main. It stands apart, because nothing depends on it. */
export function SuggestionCard(
  props: FiledProps & { icon: AgentIconValue; problem: string | null },
) {
  const { held, icon, busy, problem, onAnswer, onDecline } = props;
  return (
    <Card icon={icon} title={held.title} note={held.reason}>
      <Buttons>
        <Button
          kind="main"
          disabled={busy}
          onClick={() => {
            onAnswer(held.verb.one);
          }}
        >
          {held.verb.one}
        </Button>
        <Button kind="quiet" disabled={busy} onClick={onDecline}>
          No thanks
        </Button>
        <Button
          kind="quiet"
          disabled={busy}
          onClick={() => {
            onAnswer('Fewer ideas');
          }}
        >
          Fewer ideas
        </Button>
      </Buttons>
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </Card>
  );
}

const clock = (time: string) =>
  new Date(time).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
const dayName = (time: string) =>
  new Date(time).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

/** Where an event goes, where it was, and what is around it. */
export function EventMove({
  event,
}: {
  event: NonNullable<HeldAction['event']>;
}) {
  const { title, from, to, nearby } = event;
  const rows = [
    { kind: 'to', title, start: to },
    { kind: 'from', title, start: from },
    ...nearby.map(each => ({ kind: 'near', ...each })),
  ].sort((a, b) => a.start.localeCompare(b.start));
  const days = [...new Set(rows.map(({ start }) => start.slice(0, 10)))];
  return (
    <div className="nw-event">
      {days.map(day => (
        <div key={day} role="group" aria-label={dayName(`${day}T00:00`)}>
          <div className="nw-muted">{dayName(`${day}T00:00`)}</div>
          {rows
            .filter(({ start }) => start.startsWith(day))
            .map(row => (
              <div key={`${row.kind}-${row.start}-${row.title}`}>
                <span>{row.start.includes('T') ? clock(row.start) : ''}</span>
                <div data-kind={row.kind}>
                  {row.kind === 'from' ? <s>{row.title}</s> : row.title}
                </div>
              </div>
            ))}
        </div>
      ))}
    </div>
  );
}

/** Lines only the old text has, in the place they were, then all of the new. */
export function changedLines(before: string, after: string) {
  const [old, next] = [before.split('\n'), after.split('\n')];
  const common = old.map(() => next.map(() => 0));
  const at = (i: number, j: number) => common[i]?.[j] ?? 0;
  for (let i = old.length - 1; i >= 0; i -= 1)
    for (let j = next.length - 1; j >= 0; j -= 1) {
      const row = common[i];
      if (row)
        row[j] =
          old[i] === next[j]
            ? at(i + 1, j + 1) + 1
            : Math.max(at(i + 1, j), at(i, j + 1));
    }
  const lines: { kind: 'gone' | 'new' | 'same'; text: string }[] = [];
  let [i, j] = [0, 0];
  while (i < old.length || j < next.length) {
    if (i < old.length && j < next.length && old[i] === next[j]) {
      lines.push({ kind: 'same', text: next[j] ?? '' });
      i += 1;
      j += 1;
    } else if (
      j >= next.length ||
      (i < old.length && at(i + 1, j) >= at(i, j + 1))
    ) {
      lines.push({ kind: 'gone', text: old[i] ?? '' });
      i += 1;
    } else {
      lines.push({ kind: 'new', text: next[j] ?? '' });
      j += 1;
    }
  }
  return lines.filter(({ text }) => text.trim());
}

export const Changes = ({ before, after }: { before: string; after: string }) =>
  changedLines(before, after).map(({ kind, text }, index) =>
    kind === 'gone' ? (
      <s key={index}>{text}</s>
    ) : (
      <span key={index} data-kind={kind}>
        {text}
      </span>
    ),
  );
