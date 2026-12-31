import { UnstyledButton } from '@mantine/core';
import { Button, Buttons } from '@nightwatch/components';
import type { Block, Drawn, PageView } from '@nightwatch/shared';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AgentText } from './agent-text.tsx';
import { call, useView } from './store.ts';
import { useAction } from './use-action.ts';

/** An agent can't make a component so tall that it hides the rest of the app. */
const TALLEST = 6000;
/** Tells the chat around a page that it has a new height. */
export const PAGE_GREW = 'page-grew';

/** Components run the agent's own code, in a frame that can't load or send. */
function Frame(props: {
  page: PageView;
  blocks: Drawn[];
  preview?: boolean;
  /** An earlier version the user is only looking at. */
  trying?: boolean;
}) {
  const { page, blocks, preview = false, trying = false } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [height, setHeight] = useState(80);
  const { id, code, title } = page;
  useEffect(() => {
    const hear = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const said = event.data as Partial<Record<string, unknown>> | null;
      if (said?.ready === true) setReady(true);
      if (typeof said?.height === 'number')
        setHeight(Math.min(Math.max(said.height, 20), TALLEST));
      if (typeof said?.error === 'string' && !trying)
        void call('pageFailed', {
          pageId: id,
          component: String(said.component),
          error: said.error.slice(0, 2000),
        }).catch(() => undefined);
    };
    window.addEventListener('message', hear);
    return () => {
      window.removeEventListener('message', hear);
    };
  }, [id, trying]);
  useLayoutEffect(() => {
    frame.current?.dispatchEvent(new Event(PAGE_GREW, { bubbles: true }));
  }, [height]);
  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage({ blocks, code }, '*');
  }, [ready, blocks, code]);
  return (
    <iframe
      ref={frame}
      className="page-frame"
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      src="nightwatch-page://frame/"
      style={{ height }}
      tabIndex={preview ? -1 : undefined}
    />
  );
}

/** Each text on its own, and components side by side together. */
function grouped(blocks: Block[]): (string | Drawn[])[] {
  const groups: (string | Drawn[])[] = [];
  for (const block of blocks) {
    const last = groups.at(-1);
    if (typeof block === 'string') groups.push(block);
    else if (Array.isArray(last)) last.push(block);
    else groups.push([block]);
  }
  return groups;
}

/**
 * The parts of a page. Markdown can't run anything, so the app draws it, as it
 * does in chat, and its links work.
 */
function Drawing(props: {
  page: PageView;
  preview?: boolean;
  /** An earlier version the user is only looking at. */
  trying?: boolean;
}) {
  const { page, preview = false, trying = false } = props;
  const parts = useRef<HTMLDivElement>(null);
  // Kept, because new ones would make every frame draw again.
  const groups = useMemo(() => grouped(page.blocks), [page.blocks]);
  // The words come after the page is loaded, and have their height at once.
  useLayoutEffect(() => {
    parts.current?.dispatchEvent(new Event(PAGE_GREW, { bubbles: true }));
  }, [groups]);
  return (
    <div ref={parts} className={`page-parts${preview ? ' page-preview' : ''}`}>
      {groups.map((group, index) =>
        typeof group === 'string' ? (
          <AgentText
            key={index}
            className="page-words"
            text={group}
            links={!preview}
          />
        ) : (
          <Frame
            key={index}
            page={page}
            blocks={group}
            preview={preview}
            trying={trying}
          />
        ),
      )}
    </div>
  );
}

const dayAndTime = (at: number) =>
  new Date(at).toLocaleString('en-US', {
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

/** Loads a page, and again when the agent changes something. */
function usePage(pageId: string, look: number | undefined) {
  const { state } = useView();
  const [page, setPage] = useState<PageView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const seen = useRef('');
  useEffect(() => {
    void call('page', { pageId, look }).then(
      loaded => {
        // The same page again would make the frame draw for nothing.
        const text = JSON.stringify(loaded);
        if (text !== seen.current) setPage(loaded);
        seen.current = text;
        setProblem(null);
      },
      (error: unknown) => {
        setProblem((error as Error).message);
      },
    );
  }, [pageId, look, state]);
  return { page, problem };
}

/** The middle of a list item that holds a page. */
export function PagePreview({ pageId }: { pageId: string }) {
  const { page } = usePage(pageId, undefined);
  return page && <Drawing page={page} preview />;
}

/** A whole page an agent made. The app draws everything around the drawing. */
export function PageCard({ pageId }: { pageId: string }) {
  const { state } = useView();
  const [look, setLook] = useState<number>();
  const [choosing, setChoosing] = useState(false);
  const { page, problem: missing } = usePage(pageId, look);
  const { busy, problem, act } = useAction();
  if (missing) return <p className="nw-note">{missing}</p>;
  if (!page) return null;
  const agent = state?.agents.find(({ id }) => id === page.agentId);
  const name = agent?.name ?? 'an agent';
  const { versions, buttons, links } = page;
  return (
    <>
      <section className="page-card" aria-label={page.title}>
        <h2>{page.title}</h2>
        {page.summary && <p>{page.summary}</p>}
        <Drawing page={page} trying={look !== undefined} />
        {(buttons.length > 0 || links.length > 0) && (
          <Buttons>
            {buttons.map((button, index) => (
              <Button
                key={button}
                kind={index ? 'plain' : 'main'}
                disabled={busy}
                onClick={() => {
                  act(() => call('pressPage', { pageId, button }));
                }}
              >
                {button}
              </Button>
            ))}
            {links.map(({ label, url }) => (
              <a
                key={url}
                className="nw-button nw-plain"
                href={url}
                title={url}
                target="_blank"
                rel="noreferrer"
              >
                {label}
                <span className="nw-host">{new URL(url).host}</span>
              </a>
            ))}
          </Buttons>
        )}
      </section>
      <div className="page-foot">
        <span className="nw-grow">
          Page made by {name}
          {page.from && `, from ${page.from}`}.
        </span>
        {versions.length > 1 && (
          <UnstyledButton
            type="button"
            aria-expanded={choosing}
            onClick={() => {
              setChoosing(!choosing);
              setLook(undefined);
            }}
          >
            Earlier versions
          </UnstyledButton>
        )}
      </div>
      {choosing && (
        <div className="looks" role="group" aria-label="Earlier versions">
          {versions.map(({ id, at, current }) => (
            <UnstyledButton
              type="button"
              key={id}
              className="nw-chip"
              aria-pressed={current}
              onClick={() => {
                setLook(id);
              }}
            >
              {dayAndTime(at)}
            </UnstyledButton>
          ))}
          {look !== undefined && (
            <Button
              kind="main"
              disabled={busy}
              onClick={() => {
                act(async () => {
                  await call('useLook', { pageId, look });
                  setChoosing(false);
                  setLook(undefined);
                });
              }}
            >
              Use this one
            </Button>
          )}
        </div>
      )}
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
