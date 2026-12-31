import { UnstyledButton } from '@mantine/core';
import type { PageView } from '@nightwatch/shared';
import { useEffect, useRef, useState } from 'react';

type Link = PageView['links'][number];

const site = (url: string) => new URL(url).host.replace(/^www\./, '');

function PageLink({ label, url }: Link) {
  return (
    <a href={url} title={url} target="_blank" rel="noreferrer">
      <span className="page-link-label">{label}</span>{' '}
      <span className="page-link-host">{site(url)}</span>
    </a>
  );
}

/** One pill for all of a page's links. Pointing at it lists them. */
export function PageLinks({ links }: { links: Link[] }) {
  const pill = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const timer = useRef<number>(undefined);
  /** Clicked open, so it stays when the pointer leaves. */
  const pinned = useRef(false);
  const [open, setOpen] = useState(false);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );
  const [first] = links;
  if (!first) return null;
  if (links.length === 1)
    return (
      <div className="page-links">
        <PageLink {...first} />
      </div>
    );

  const show = () => {
    clearTimeout(timer.current);
    // Naming the pill as the source anchors the list to it, puts the list
    // next in tab order, and keeps a click on the pill from closing it.
    if (pill.current) list.current?.showPopover({ source: pill.current });
  };
  const enter = () => {
    clearTimeout(timer.current);
    if (!open) timer.current = window.setTimeout(show, 100);
  };
  // The wait lets the pointer cross the gap between the pill and the list.
  const leave = () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (!pinned.current && !list.current?.contains(document.activeElement))
        list.current?.hidePopover();
    }, 200);
  };
  return (
    <div className="page-links" onPointerEnter={enter} onPointerLeave={leave}>
      <UnstyledButton
        ref={pill}
        type="button"
        className="page-links-pill"
        aria-expanded={open}
        onClick={() => {
          if (pinned.current) {
            list.current?.hidePopover();
            return;
          }
          pinned.current = true;
          show();
        }}
      >
        <span className="page-link-label">{site(first.url)}</span>{' '}
        <span className="page-link-more">+{links.length - 1} more</span>
      </UnstyledButton>
      <div
        ref={list}
        popover="auto"
        className="page-links-list"
        role="group"
        aria-label="Links"
        onToggle={event => {
          const opened = event.newState === 'open';
          setOpen(opened);
          if (!opened) pinned.current = false;
        }}
      >
        {links.map(link => (
          <PageLink key={link.url} {...link} />
        ))}
      </div>
    </div>
  );
}
