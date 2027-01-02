import { UnstyledButton } from '@mantine/core';
import { Button, Buttons, Chevron } from '@nightwatch/components';
import { plural, type ChatEntry, type Digest } from '@nightwatch/shared';
import { useContext, useState } from 'react';
import { AgentText } from './agent-text.tsx';
import type { Shown } from './results.ts';
import { call } from './store.ts';
import { ShownTimes } from './times.ts';
import { useAction } from './use-action.ts';

const dayOf = (at: number) =>
  new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const timeOf = (at: number) =>
  new Date(at).toLocaleString('en-US', {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

/** What a chat is made of: entries, and updates that are shown as one. */
export type Block =
  | { kind: 'entry'; entry: Shown }
  | { kind: 'digest'; digest: Digest; entries: ChatEntry[] };

/** One update alone is just a message. */
export function inBlocks(entries: Shown[], digests: Digest[]): Block[] {
  const groups = new Map(
    digests
      .filter(({ updates }) => updates.length > 1)
      .flatMap(digest => {
        const group = {
          kind: 'digest' as const,
          digest,
          entries: [] as ChatEntry[],
        };
        return digest.updates.map(({ run }) => [run, group] as const);
      }),
  );
  const blocks: Block[] = [];
  for (const entry of entries) {
    const group = entry.run ? groups.get(entry.run) : undefined;
    const last = blocks.at(-1);
    if (
      entry.kind === 'results' &&
      last?.kind === 'entry' &&
      last.entry.kind === 'results'
    )
      // What several updates brought is one list under their summary.
      last.entry = {
        ...entry,
        items: [...last.entry.items, ...entry.items],
      };
    else if (!group || entry.kind === 'results' || entry.kind === 'cleared')
      blocks.push({ kind: 'entry', entry });
    else {
      if (!group.entries.length) blocks.push(group);
      group.entries.push(entry);
    }
  }
  return blocks;
}

/** The summary, then each update on a line of its own that opens. */
export function DigestCard({
  agentId,
  digest,
  entries,
  draw,
  goTo,
}: {
  agentId: string;
  digest: Digest;
  entries: ChatEntry[];
  draw: (entry: ChatEntry) => React.ReactNode;
  /** A message to start with in view. */
  goTo?: string | undefined;
}) {
  // Pages are always in view, so only the rest needs opening.
  const wanted =
    entries.find(({ id: each, kind }) => each === goTo && kind !== 'page')
      ?.run ?? null;
  const [listed, setListed] = useState(wanted !== null);
  const [open, setOpen] = useState(wanted);
  const { last } = useContext(ShownTimes);
  const { busy, problem, act } = useAction();
  const { id, updates, summary, summarizing } = digest;
  const from = dayOf(updates[0]?.at ?? 0);
  const to = dayOf(updates.at(-1)?.at ?? 0);
  const count = plural(updates.length, 'update');
  const newest = entries.filter(({ run }) => run === updates.at(-1)?.run);
  // Pages are for using, so they stay in view.
  const isPage = ({ kind }: ChatEntry) => kind === 'page';
  const writing = busy || summarizing;
  return (
    <section
      className="digest"
      aria-label={`${count}, ${from === to ? from : `${from} to ${to}`}`}
    >
      <div className="cause">
        {count}, {from === to ? from : `${from} to ${to}`}
      </div>
      {summary !== null ? (
        <AgentText text={summary} />
      ) : (
        !listed && newest.filter(({ kind }) => kind === 'agent').map(draw)
      )}
      <Buttons>
        <UnstyledButton
          type="button"
          className="work-head"
          aria-expanded={listed}
          onClick={() => {
            setListed(!listed);
          }}
        >
          {listed ? 'Hide' : 'Show'} {count}
          <Chevron open={listed} />
        </UnstyledButton>
        {summary === null && (
          <Button
            kind="quiet"
            disabled={writing}
            onClick={() => {
              act(() => call('summarize', { agentId, digestId: id }));
            }}
          >
            {writing ? 'Summarizing' : 'Summarize for me'}
          </Button>
        )}
      </Buttons>
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
      {listed && (
        <div className="steps updates">
          {[...updates].reverse().map(({ run, title, at }) => (
            <div key={run}>
              <UnstyledButton
                type="button"
                aria-expanded={open === run}
                onClick={() => {
                  setOpen(open === run ? null : run);
                }}
              >
                <span className="nw-muted">{timeOf(at)}</span>
                <span className="nw-grow">{title}</span>
                <Chevron open={open === run} />
              </UnstyledButton>
              {open === run && (
                <div className="update">
                  {entries
                    .filter(entry => entry.run === run && !isPage(entry))
                    .map(draw)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {entries.filter(isPage).map(draw)}
      {last?.id === id && <div className="sent">{last.text}</div>}
    </section>
  );
}
