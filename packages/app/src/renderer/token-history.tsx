import { Tooltip } from '@mantine/core';
import { Button } from '@nightwatch/components';
import {
  formatTokens,
  totalTokens,
  type TokenCount,
  type TokenHistory,
} from '@nightwatch/shared';
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import './token-history.css';

const columns = 8;
const quartersPerDay = 96;
const daysPerPage = 35;
const dayLength = 86_400_000;
const emptyQuarter = { input: 0, cached: 0, output: 0 };
const longDate = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'full',
  timeZone: 'UTC',
});
const shortDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const quarterTime = (quarter: number) => {
  const hour = Math.floor(quarter / 4) % 24;
  const minutes = String((quarter % 4) * 15).padStart(2, '0');
  return `${hour % 12 || 12}:${minutes} ${hour < 12 ? 'AM' : 'PM'}`;
};
const quarterRange = (quarter: number) =>
  `${quarterTime(quarter)} – ${quarterTime(quarter + 1)}`;
const dayStamp = (day: string) => Date.parse(`${day}T00:00:00Z`);

interface Day {
  date: number;
  total: number;
  quarters: (TokenCount | null)[];
}

function visibleDays(history: TokenHistory, offset: number): Day[] {
  const stored = new Map(history.days.map(day => [day.day, day]));
  const end = dayStamp(history.through) - offset * daysPerPage * dayLength;
  const start = Math.max(
    dayStamp(history.from),
    end - (daysPerPage - 1) * dayLength,
  );
  const days: Day[] = [];
  for (let date = start; date <= end; date += dayLength) {
    const key = new Date(date).toISOString().slice(0, 10);
    const daily = stored.get(key);
    const total = daily?.total ?? 0;
    const recorded = new Map(
      daily?.quarters.map(quarter => [quarter.quarter, quarter]),
    );
    const tracked = [...recorded.values()].reduce(
      (sum, quarter) => sum + totalTokens(quarter),
      0,
    );
    const unplaced = Math.max(0, total - tracked);
    const quarters = Array.from({ length: quartersPerDay }, (_, quarter) => {
      const known = recorded.get(quarter);
      if (known) return known;
      if (
        unplaced > 0 &&
        (key !== history.trackingFrom.day ||
          quarter <= history.trackingFrom.quarter)
      )
        return null;
      return emptyQuarter;
    });
    days.push({ date, total, quarters });
  }
  return days;
}

function dotColor(tokens: number, peak: number) {
  if (!tokens) return 'var(--usage-zero)';
  const intensity = (tokens / peak) ** 0.4;
  const [from, to, share] =
    intensity < 0.5
      ? ['--usage-light', '--usage-mid', intensity * 200]
      : ['--usage-mid', '--usage-heavy', (intensity - 0.5) * 200];
  return `color-mix(in oklab, var(${to}) ${share}%, var(${from}))`;
}

type Selection = { date: number; quarter: number; target: HTMLButtonElement };
const moves: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -columns,
  ArrowDown: columns,
};

const DayBlock = memo(function DayBlock({
  day,
  peak,
  show,
  hide,
}: {
  day: Day;
  peak: number;
  show: (selection: Selection) => void;
  hide: (target: HTMLButtonElement) => void;
}) {
  const [cursor, setCursor] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (event: KeyboardEvent, quarter: number) => {
    const step = moves[event.key];
    let next: number;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = quartersPerDay - 1;
    else if (step) next = quarter + step;
    else return;
    event.preventDefault();
    buttons.current[next]?.focus();
  };

  return (
    <div
      className="token-day"
      role="group"
      aria-label={`${longDate.format(day.date)}, ${formatTokens(day.total)} tokens for the day`}
    >
      <div className="token-day-grid">
        {day.quarters.map((use, quarter) => {
          const tokens = use ? totalTokens(use) : 0;
          const select = (target: HTMLButtonElement) =>
            show({ date: day.date, quarter, target });
          const count = use
            ? `${formatTokens(tokens)} tokens, ${formatTokens(use.cached)} from cache`
            : '0 recorded tokens';
          return (
            <Button
              key={quarter}
              className="usage-dot"
              aria-label={`${quarterRange(quarter)}, ${count}`}
              tabIndex={quarter === cursor ? 0 : -1}
              ref={button => {
                buttons.current[quarter] = button;
              }}
              style={{ '--dot-color': dotColor(tokens, peak) } as CSSProperties}
              onPointerEnter={event => select(event.currentTarget)}
              onPointerLeave={event => hide(event.currentTarget)}
              onFocus={event => {
                setCursor(quarter);
                select(event.currentTarget);
              }}
              onBlur={event => {
                if (!event.currentTarget.matches(':hover'))
                  hide(event.currentTarget);
              }}
              onClick={event => select(event.currentTarget)}
              onKeyDown={event => move(event, quarter)}
            />
          );
        })}
      </div>
      <span className="token-day-date">{shortDate.format(day.date)}</span>
    </div>
  );
});

export function UsageChart({ history }: { history: TokenHistory }) {
  const heading = useId();
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Selection | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  const cancelHide = useCallback(
    () => window.clearTimeout(hideTimer.current),
    [],
  );
  const show = useCallback(
    (selection: Selection) => {
      cancelHide();
      setSelected(selection);
    },
    [cancelHide],
  );
  const hide = useCallback(
    (target: HTMLButtonElement) => {
      cancelHide();
      // Give the pointer time to cross the gap from the dot to the tooltip.
      hideTimer.current = window.setTimeout(() => {
        if (!target.matches(':focus-visible'))
          setSelected(current => (current?.target === target ? null : current));
      }, 150);
    },
    [cancelHide],
  );
  const dismiss = useCallback(() => {
    cancelHide();
    setSelected(null);
  }, [cancelHide]);
  useEffect(() => cancelHide, [cancelHide]);
  const days = useMemo(() => visibleDays(history, offset), [history, offset]);
  const peak = useMemo(
    () =>
      history.days.reduce(
        (max, { quarters }) =>
          quarters.reduce(
            (max, quarter) => Math.max(max, totalTokens(quarter)),
            max,
          ),
        0,
      ),
    [history],
  );
  const selectedDay = days.find(day => day.date === selected?.date);
  const selectedUse = selected && selectedDay?.quarters[selected.quarter];
  const tooltipOpen = Boolean(selected && selectedDay);
  useEffect(() => {
    if (!tooltipOpen) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [tooltipOpen, dismiss]);
  const first = days[0]?.date ?? dayStamp(history.from);
  const last = days.at(-1)?.date ?? first;
  const canPage =
    dayStamp(history.through) - dayStamp(history.from) >=
    daysPerPage * dayLength;

  return (
    <section className="usage-chart" aria-labelledby={heading}>
      <div className="usage-chart-head">
        <h3 id={heading}>Usage by day</h3>
        <div
          className="usage-scale"
          role="img"
          aria-label="Soft white is zero recorded tokens. Darker blue is more tokens."
        >
          <span>0</span>
          <span className="usage-scale-ramp" aria-hidden="true" />
          <span>More</span>
        </div>
      </div>
      <div className="token-days">
        {days.map(day => (
          <DayBlock
            key={day.date}
            day={day}
            peak={peak}
            show={show}
            hide={hide}
          />
        ))}
      </div>
      {selected && selectedDay && (
        <Tooltip
          opened
          interactive
          target={selected.target}
          floatingStrategy="fixed"
          events={{ hover: false, focus: false, touch: false }}
          transitionProps={{ duration: 0 }}
          offset={8}
          className="usage-tooltip"
          label={
            <div
              className="usage-tooltip-content"
              onPointerEnter={cancelHide}
              onPointerLeave={() => hide(selected.target)}
            >
              <span className="usage-tooltip-time">
                {shortDate.format(selected.date)} ·{' '}
                {quarterRange(selected.quarter)}
              </span>
              <div className="usage-tooltip-count">
                <strong>
                  {selectedUse
                    ? `${formatTokens(totalTokens(selectedUse))} tokens`
                    : '0 recorded tokens'}
                </strong>
                {selectedUse && (
                  <span>{formatTokens(selectedUse.cached)} from cache</span>
                )}
              </div>
              <span className="usage-tooltip-day">
                {formatTokens(selectedDay.total)} tokens for the day
              </span>
            </div>
          }
        />
      )}
      {canPage && (
        <div className="usage-chart-pages">
          <span>
            {shortDate.format(first)} – {shortDate.format(last)}
          </span>
          <Button
            aria-disabled={first <= dayStamp(history.from)}
            onClick={() => {
              if (first > dayStamp(history.from)) {
                dismiss();
                setOffset(offset + 1);
              }
            }}
          >
            Earlier
          </Button>
          <Button
            aria-disabled={offset === 0}
            onClick={() => {
              if (offset > 0) {
                dismiss();
                setOffset(offset - 1);
              }
            }}
          >
            Later
          </Button>
        </div>
      )}
    </section>
  );
}
