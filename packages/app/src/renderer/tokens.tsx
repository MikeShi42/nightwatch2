import { Menu } from '@nightwatch/components';
import {
  formatTokens,
  totalTokens,
  type TokenCount,
  type TokenUse,
} from '@nightwatch/shared';
import { useEffect, useState } from 'react';
import { call, useView } from './store.ts';
import { UsageChart } from './token-history.tsx';

const periods = [
  { name: 'Today', days: 1 },
  { name: 'Last 7 days', days: 7 },
  { name: 'Last 30 days', days: 30 },
  { name: 'All time', days: null },
];
function Count({ name, use }: { name: string; use: TokenCount }) {
  const total = totalTokens(use);
  return (
    <div className="setting" role="listitem" aria-label={name}>
      <span className="nw-grow">
        {name}
        <small>
          {[
            `${formatTokens(use.input)} read`,
            use.cached > 0 && `${formatTokens(use.cached)} read from cache`,
            `${formatTokens(use.output)} written`,
          ]
            .filter(Boolean)
            .join(', ')}
        </small>
      </span>
      <span className="nw-number">{formatTokens(total)}</span>
    </div>
  );
}

/** Tokens used, by where and by whom. */
export function Tokens() {
  const { state } = useView();
  const [days, setDays] = useState<number | null>(7);
  const [result, setResult] = useState<{
    days: number | null;
    use: TokenUse;
  }>();
  const use = result?.days === days ? result.use : undefined;
  useEffect(() => {
    let request = 0;
    const refresh = () => {
      const id = ++request;
      void call('usage', { days, byDay: true }).then(
        found => {
          if (id === request) setResult({ days, use: found });
        },
        () => undefined,
      );
    };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      request++;
      window.clearInterval(timer);
    };
  }, [days, state]);
  return (
    <section>
      <div className="tokens-head">
        <h2>Tokens used</h2>
        <Menu
          aria-label="Tokens used in"
          value={String(days)}
          onChange={({ target }) => {
            setDays(target.value === 'null' ? null : Number(target.value));
          }}
        >
          {periods.map(({ name, days: value }) => (
            <option key={name} value={String(value)}>
              {name}
            </option>
          ))}
        </Menu>
      </div>
      {use?.history && <UsageChart key={String(days)} history={use.history} />}
      {use && !use.providers.length && <p>Nothing yet.</p>}
      {use && use.providers.length > 0 && (
        <>
          <h3>By provider</h3>
          <div role="list" aria-label="By provider">
            {use.providers.flatMap(({ id, name, models }) =>
              models.map(model => (
                <Count
                  key={`${id} ${model.name}`}
                  name={`${name}, ${model.name}`}
                  use={model}
                />
              )),
            )}
          </div>
          <h3>By agent</h3>
          <div role="list" aria-label="By agent">
            {use.agents.map(agent => (
              <Count key={agent.id} name={agent.name} use={agent} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
