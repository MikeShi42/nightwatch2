/**
 * Draws a page an agent made. This runs in a frame of its own, with an address
 * that has nothing in common with the app: no network, no storage, no way to
 * go anywhere, and no way to the app except the three messages below.
 */
import * as library from '@nightwatch/components/library';
import type { Block, ReadyName, ReadyParams } from '@nightwatch/shared';
import * as React from 'react';
import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Words } from './words.tsx';

/** Each one has to take what the daemon lets through for it. */
const ready: { [Name in ReadyName]: (params: ReadyParams<Name>) => ReactNode } =
  library;

interface Page {
  blocks: Block[];
  code: Record<string, string>;
}
type Draw = (params: Record<string, unknown>) => ReactNode;

for (const name of [
  ...['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel'],
  ...['WebTransport', 'WebSocket', 'EventSource'],
])
  Reflect.deleteProperty(window, name);

const tell = (message: object) => {
  window.parent.postMessage({ nightwatch: true, ...message }, '*');
};
const failed = (component: string, error: unknown) => {
  tell({ component, error: String(error).slice(0, 2000) });
};

const hooks = {
  React,
  useState: React.useState,
  useMemo: React.useMemo,
  useCallback: React.useCallback,
  useRef: React.useRef,
  useEffect: React.useEffect,
  useId: React.useId,
};

function load(name: string, code: string | undefined): Draw {
  if (code === undefined) {
    if (!Object.hasOwn(ready, name)) throw new Error(`There is no ${name}.`);
    return ready[name as keyof typeof ready] as unknown as Draw;
  }
  const given = { ...hooks, ...ready };
  // What an agent wrote. The frame around it is what makes this safe.
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const make = new Function(
    ...Object.keys(given),
    `'use strict'; ${code}\nreturn ${name};`,
  ) as (...values: unknown[]) => Draw;
  return make(...Object.values(given));
}

class Guard extends Component<
  { name: string; children: ReactNode },
  { broken: boolean }
> {
  override state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  override componentDidCatch(error: unknown) {
    failed(this.props.name, error);
  }
  override render() {
    return this.state.broken ? (
      <p className="broken">
        This part couldn’t be drawn. The agent will see why.
      </p>
    ) : (
      this.props.children
    );
  }
}

function Part({
  name,
  code,
  params,
}: {
  name: string;
  code: string | undefined;
  params: Record<string, unknown>;
}) {
  // Made once for this code. A new version comes with a new key.
  const [Own] = React.useState(() => load(name, code));
  return React.createElement(Own, params);
}

const root = document.getElementById('page');
if (root) {
  const page = createRoot(root);
  new ResizeObserver(() => {
    tell({ height: Math.ceil(root.getBoundingClientRect().height) });
  }).observe(root);
  window.addEventListener('message', event => {
    if (event.source !== window.parent) return;
    const { blocks, code } = event.data as Page;
    page.render(
      blocks.map((block, index) =>
        typeof block === 'string' ? (
          <Guard key={`${index}-words`} name="Markdown">
            <Words text={block} />
          </Guard>
        ) : (
          <Guard
            key={`${index}-${code[block.component] ?? ''}`}
            name={block.component}
          >
            <Part
              name={block.component}
              code={code[block.component]}
              params={block.params}
            />
          </Guard>
        ),
      ),
    );
  });
  tell({ ready: true });
}
