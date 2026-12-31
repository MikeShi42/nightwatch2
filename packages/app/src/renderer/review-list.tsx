import { NewAgentCard } from './new-agent-card.tsx';
import { AgentCard, ReviewItem, type Decision } from '@nightwatch/components';
import type { AppState, HeldAction } from '@nightwatch/shared';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AgentText } from './agent-text.tsx';
import { EmailView } from './email.tsx';
import { OpenAgent } from './open-agent.ts';
import { PagePreview } from './page-view.tsx';
import { ActiveList } from './results.ts';
import { call } from './store.ts';

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  Boolean(target.closest('input:not([type=checkbox]), textarea, select'));

export interface Section {
  title: string | null;
  items: HeldAction[];
}

/** Problems come first. Then what Main chose, in its order. */
export function inSections(held: HeldAction[], state: AppState): Section[] {
  const { topics = [], raised = [] } = state.list ?? {};
  const place = ({ topic, component }: HeldAction) => {
    if (component === 'problem') return -1;
    const at = topics.indexOf(topic);
    return at === -1 ? topics.length : at;
  };
  const items = held
    .filter(({ component }) => component !== 'suggestion')
    .sort((a, b) => place(a) - place(b));
  const needed = ({ needsYou, topic }: HeldAction) =>
    needsYou || raised.includes(topic);
  const needs = items.filter(needed);
  return [
    { title: 'Needs you', items: needs },
    {
      // It only says what sets these apart from what needs the user.
      title: needs.length ? 'Good to know' : null,
      items: items.filter(each => !needed(each)),
    },
  ].filter(section => section.items.length);
}

/** The open list. J and K move, E approves, X is not now. */
export function ReviewItems({
  sections,
  state,
  within,
  list = 'list',
}: {
  sections: Section[];
  state: AppState;
  /** The agent whose chat this is in. */
  within?: string;
  /** Its name among the lists in this chat. */
  list?: string;
}) {
  const [picked, pick] = useState<string | null | undefined>();
  const lists = useContext(ActiveList);
  const active = !lists || lists.active === list;
  const use = lists?.use;
  const setPicked = useCallback(
    (id: string | null | undefined, history = false) => {
      pick(id);
      use?.(list, history);
    },
    [use, list],
  );
  const [problems, setProblems] = useState<Partial<Record<string, string>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const openAgent = useContext(OpenAgent);
  const root = useRef<HTMLDivElement>(null);
  const items = sections.flatMap(section => section.items);
  const waiting = items.filter(({ status }) => status === 'pending');
  // Until the user picks one, the first that still needs them is open.
  const open =
    picked === null || !active
      ? null
      : (items.find(({ id }) => id === picked)?.id ?? waiting[0]?.id ?? null);

  const answer = useCallback(
    (held: HeldAction, work: () => Promise<unknown>) => {
      setBusy(held.id);
      setProblems(before => ({ ...before, [held.id]: undefined }));
      const after = waiting.find(({ id }) => id !== held.id)?.id;
      void work()
        .then(() => {
          pick(before =>
            open === held.id && (before === undefined || before === held.id)
              ? after
              : before,
          );
        })
        .catch((error: unknown) => {
          setProblems(before => ({
            ...before,
            [held.id]: (error as Error).message,
          }));
        })
        .finally(() => {
          setBusy(null);
        });
    },
    [waiting, open],
  );
  const decline = (held: HeldAction, instead?: string) => {
    answer(held, () => call('decline', { heldId: held.id, answer: instead }));
  };

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat)
        return;
      if (!active || typing(event.target) || busy) return;
      const at = waiting.findIndex(({ id }) => id === open);
      const held = waiting[at];
      const move = (to: number) => {
        const next = waiting[Math.min(Math.max(to, 0), waiting.length - 1)];
        if (next) setPicked(next.id);
      };
      if (event.key === 'j') move(at + 1);
      else if (event.key === 'k') move(at === -1 ? 0 : at - 1);
      else if (event.key === 'e')
        root.current
          ?.querySelector<HTMLElement>('[data-approve]:not(:disabled)')
          ?.click();
      else if (event.key === 'x' && held) decline(held);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', press);
    return () => {
      window.removeEventListener('keydown', press);
    };
  });

  const draw = (held: HeldAction) => (
    <ReviewItem
      agent={state.agents.find(({ id }) => id === held.agentId)?.name}
      drawText={text => <AgentText text={text} />}
      onArchive={() => {
        answer(held, () => call('archive', { heldId: held.id }));
      }}
      onOpenAgent={
        held.agentId === within
          ? undefined
          : () => {
              openAgent(held.agentId);
            }
      }
      // A new batch under the same topic starts with fresh ticks.
      key={held.id}
      held={held}
      icon={state.agents.find(({ id }) => id === held.agentId)?.icon ?? ''}
      open={held.id === open}
      busy={busy === held.id}
      problem={problems[held.id]}
      onToggle={() => {
        const next = held.id === open ? null : held.id;
        setPicked(next, next !== null && held.status !== 'pending');
      }}
      onApprove={({ include, edits }: Decision) => {
        answer(held, () =>
          call('approve', { heldId: held.id, include, edits }),
        );
      }}
      onDecline={instead => {
        decline(held, instead);
      }}
      onAnswer={(text, button) => {
        answer(held, () =>
          call('answer', { heldId: held.id, answer: text, button }),
        );
      }}
      onFill={values => {
        answer(held, () => call('answerForm', { heldId: held.id, values }));
      }}
      drawAgent={({ proposedAgent, createdAgentId }) => {
        if (
          createdAgentId &&
          state.agents.some(agent => agent.id === createdAgentId)
        ) {
          return (
            <NewAgentCard
              agentId={createdAgentId}
              onOpen={() => {
                openAgent(createdAgentId);
              }}
            />
          );
        }
        return (
          proposedAgent && (
            <AgentCard icon={proposedAgent.icon} agent={proposedAgent} />
          )
        );
      }}
      drawPage={pageId => <PagePreview pageId={pageId} />}
      onOpenPage={pageId => {
        openAgent(held.agentId, pageId);
      }}
      drawEmail={(source, archived) => (
        <EmailView
          key={source.id}
          source={source}
          archived={archived}
          address={state.gmail?.address}
        />
      )}
      onNext={choice => {
        answer(held, () => call('answerNext', { heldId: held.id, choice }));
      }}
    />
  );
  return (
    <div ref={root} className="sections">
      {sections.map(section => (
        <section key={section.title ?? ''} className="needs">
          {section.title && <h2>{section.title}</h2>}
          <div>{section.items.map(draw)}</div>
        </section>
      ))}
    </div>
  );
}

export const KeyHints = () => (
  <div className="keys" aria-hidden="true">
    <span>
      <b>J K</b> move
    </span>
    <span>
      <b>E</b> approve
    </span>
    <span>
      <b>X</b> not now
    </span>
    <span>
      <b>/</b> message Main
    </span>
  </div>
);
