import { needCount } from './open-items.ts';
import { UnstyledButton } from '@mantine/core';
import {
  AgentIcon,
  ConstellationIcon,
  Moon,
  NavListIcon,
  NavSkyIcon,
  Plus,
  WorkingIcon,
} from '@nightwatch/components';
import {
  formatTokens,
  type AgentSummary,
  type AppState,
} from '@nightwatch/shared';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { evalRun } from './eval-run.ts';
import { NewAgent } from './agent-pages.tsx';
import { paintAurora, watchAurora } from './aurora.ts';
import { inCloud } from './models.tsx';
import { call } from './store.ts';
import './nav.css';

export const pageNames = {
  archived: 'Archived',
  connections: 'Connections',
  settings: 'Settings',
};
export type Page = { agent: string } | keyof typeof pageNames;

function Aurora({ sky }: { sky: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!sky || !element || !context) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let phase = 0;
    const draw = (time: number) => {
      phase = time;
      if (element.height !== element.clientHeight)
        element.height = element.clientHeight;
      paintAurora(context, phase);
    };
    const resize = new ResizeObserver(() => {
      if (!document.hidden && element.height !== element.clientHeight)
        draw(phase);
    });
    resize.observe(element);
    const stop = watchAurora(draw, {
      visibility: document,
      motion,
      hidden: () => document.hidden,
      reduced: () => motion.matches,
      every: (frame, ms) => window.setInterval(frame, ms),
      cancel: timer => window.clearInterval(timer),
    });
    return () => {
      resize.disconnect();
      stop();
    };
  }, [sky]);
  return (
    <canvas
      className="aurora"
      ref={canvas}
      width={264}
      height={0}
      aria-hidden="true"
    />
  );
}

function AgentButton({
  agent,
  index,
  main = false,
  link,
  needs = 0,
}: {
  /** How many of its items wait for the user. */
  needs?: number;
  agent: Pick<AgentSummary, 'name' | 'icon' | 'running' | 'unread'> &
    Partial<Pick<AgentSummary, 'schedule'>>;
  index: number;
  main?: boolean;
  link: { 'aria-current'?: 'page' | undefined; onClick: () => void };
}) {
  const { icon, name, running, unread } = agent;
  // Main follows the other agents, so it has no schedule of its own.
  const schedule = main ? undefined : agent.schedule;
  const position = {
    '--row-y': `${2 + index * 34}px`,
    '--sky-x': `${6 + (index % 3) * 84}px`,
    '--sky-y': `${6 + Math.floor(index / 3) * 66}px`,
    '--stagger': `${Math.min((index + 1) * 9, 180)}ms`,
  } as CSSProperties;
  return (
    <UnstyledButton
      type="button"
      className={main ? 'nav-agent main-link' : 'nav-agent'}
      title={schedule ? `${name}\n${schedule.full}` : name}
      data-working={running}
      style={position}
      {...link}
    >
      <span className="agent-line-icon">
        <AgentIcon
          icon={main ? 'star' : icon === 'star' ? 'inbox' : icon}
          size={main ? 17 : 16}
        />
      </span>
      <span className="agent-dot-icon">
        <ConstellationIcon icon={icon} main={main} />
      </span>
      <span className="agent-name">{name}</span>
      {(running || unread || needs > 0 || schedule?.short) && (
        <span className="agent-marks">
          {schedule?.short && (
            <span className="agent-often">{schedule.short}</span>
          )}
          {running && <WorkingIcon />}
          {needs > 0 && (
            <span
              role="img"
              className="agent-needs"
              aria-label={`${needs} ${needs === 1 ? 'needs' : 'need'} you`}
            >
              {needs}
            </span>
          )}
          {unread && (
            <span
              role="img"
              className="unread"
              aria-label="Something to read"
            />
          )}
        </span>
      )}
    </UnstyledButton>
  );
}

export function Nav({
  state,
  page,
  onPage,
  settingsAvailable,
  toggle,
  adding,
  setAdding,
}: {
  state: AppState;
  page: Page;
  onPage: (page: Page) => void;
  settingsAvailable: boolean;
  toggle: ReactNode;
  adding: boolean;
  setAdding: (adding: boolean) => void;
}) {
  const [error, setError] = useState('');
  const nav = useRef<HTMLElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const mode = state.settings.nav;
  const sky = mode === 'constellations';
  const main = state.agents.find(({ id }) => id === 'main');
  const others = state.agents.filter(({ id }) => id !== 'main');
  const link = (to: Page) => ({
    'aria-current': (
      typeof to === 'string'
        ? to === page
        : typeof page === 'object' && to.agent === page.agent
    )
      ? ('page' as const)
      : undefined,
    onClick: () => onPage(to),
  });

  useLayoutEffect(() => {
    const element = nav.current;
    if (!element) return;
    const focused = document.activeElement;
    if (scroll.current && !scroll.current.contains(focused))
      scroll.current.scrollTop = 0;
    const transitions = element
      .getAnimations({ subtree: true })
      .filter(
        animation =>
          animation instanceof CSSTransition &&
          ['top', 'left', 'width', 'height'].includes(
            animation.transitionProperty,
          ),
      );
    element.dataset.moving = String(transitions.length > 0);
    let current = true;
    const settled = () => {
      if (!current) return;
      if (
        focused instanceof HTMLElement &&
        focused.classList.contains('nav-agent') &&
        focused === document.activeElement &&
        scroll.current?.contains(focused)
      )
        focused.scrollIntoView({ block: 'nearest' });
      element.dataset.moving = 'false';
    };
    if (transitions.length)
      void Promise.allSettled(
        transitions.map(animation => animation.finished),
      ).then(settled);
    else settled();
    return () => {
      current = false;
    };
  }, [mode]);

  const toggleLabel = sky ? 'Show list' : 'Show constellations';
  return (
    <nav
      ref={nav}
      aria-label="Agents"
      className="sidebar"
      data-mode={mode}
      data-moving="false"
    >
      <Aurora sky={sky} />
      <div className="titlebar">{toggle}</div>
      <div className="brand">
        <UnstyledButton
          type="button"
          className="wordmark"
          title="Go to Main"
          onClick={link({ agent: 'main' }).onClick}
        >
          Nightwatch
        </UnstyledButton>
        {evalRun && (
          <span className="eval-badge" title="Eval run with fake accounts">
            Eval
          </span>
        )}
      </div>
      <AgentButton
        agent={
          main ?? { name: 'Main', icon: 'star', running: false, unread: false }
        }
        main
        needs={state.setup.stage === 'done' ? needCount(state) : 0}
        index={0}
        link={link({ agent: 'main' })}
      />
      <span className="agents-title" aria-hidden="true">
        Agents
      </span>
      {state.setup.stage === 'done' && (
        <UnstyledButton
          type="button"
          className="icon-button add-agent"
          aria-label="Create a new agent"
          title="Create a new agent"
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          <Plus />
        </UnstyledButton>
      )}
      <div className="agent-area">
        <div
          className="agent-scroll"
          ref={scroll}
          onScroll={event => {
            if (!sky) return;
            const area = event.currentTarget;
            const snapped = Math.round(area.scrollTop / 3) * 3;
            if (snapped !== area.scrollTop) area.scrollTop = snapped;
          }}
        >
          {others.length === 0 ? (
            <p className="agents-empty">Your agents will show up here.</p>
          ) : (
            <div
              className="agent-rows"
              style={
                {
                  '--list-height': `${others.length * 34 + 4}px`,
                  '--sky-height': `${Math.ceil(others.length / 3) * 66 + 6}px`,
                } as CSSProperties
              }
            >
              {others.map((agent, index) => (
                <AgentButton
                  agent={agent}
                  needs={needCount(state, agent.id)}
                  key={agent.id}
                  index={index}
                  link={link({ agent: agent.id })}
                />
              ))}
            </div>
          )}
          {state.archived.length > 0 && (
            <UnstyledButton
              type="button"
              className="archived-link"
              {...link('archived')}
            >
              {state.archived.length} archived
            </UnstyledButton>
          )}
        </div>
      </div>
      {adding && (
        <div className="nav-new-agent">
          <NewAgent
            onCancel={() => setAdding(false)}
            onMade={agent => {
              setAdding(false);
              onPage({ agent });
            }}
          />
        </div>
      )}
      <div className="sidebar-end">
        <div className="sidebar-links">
          <UnstyledButton
            type="button"
            disabled={!settingsAvailable}
            {...link('connections')}
          >
            Connections
          </UnstyledButton>
          <UnstyledButton
            type="button"
            disabled={!settingsAvailable}
            aria-keyshortcuts="Meta+,"
            {...link('settings')}
          >
            Settings
          </UnstyledButton>
        </div>
        {state.lastNight && (
          <div className="last-night">
            <Moon size={17} />
            <span>
              <strong>
                {state.lastNight.ran
                  ? `${formatTokens(state.lastNight.tokens)} tokens`
                  : 'Nothing ran'}
              </strong>
              <br />
              {state.lastNight.ran
                ? state.model && inCloud(state.model)
                  ? 'used last night'
                  : 'run on this Mac last night'
                : 'on this Mac last night'}
            </span>
          </div>
        )}
      </div>
      {error && (
        <p className="nav-error" role="alert">
          {error}
        </p>
      )}
      <UnstyledButton
        type="button"
        className="nav-mode"
        aria-label={toggleLabel}
        title={toggleLabel}
        onClick={() => {
          setError('');
          void call('updateSettings', {
            nav: sky ? 'list' : 'constellations',
          }).catch((error: unknown) => {
            setError(error instanceof Error ? error.message : String(error));
          });
        }}
      >
        <NavSkyIcon />
        <NavListIcon />
      </UnstyledButton>
    </nav>
  );
}
