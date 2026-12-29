import type { AgentIconValue } from '@nightwatch/shared';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { AgentIcon } from './icons.tsx';

export function Button({
  kind = 'plain',
  ...rest
}: {
  kind?: 'main' | 'plain' | 'quiet' | 'allow';
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...rest} className={`nw-button nw-${kind}`} />;
}

export const Buttons = ({ children }: { children: ReactNode }) => (
  <div className="nw-buttons">{children}</div>
);

/** A raised card with an agent's icon, a title and a line under it. */
export function Card({
  icon,
  title,
  note,
  aside,
  children,
}: {
  icon: AgentIconValue;
  title: string;
  note?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="nw-card" aria-label={title}>
      <div className="nw-card-head">
        <AgentIcon icon={icon} size={22} />
        <div className="nw-grow">
          <div className="nw-strong">{title}</div>
          {note && <div className="nw-note">{note}</div>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export const Well = ({
  children,
  label,
}: {
  children: ReactNode;
  label?: string;
}) => (
  <div
    className="nw-well"
    role={label ? 'group' : undefined}
    aria-label={label}
  >
    {children}
  </div>
);

export const Fact = ({ name, value }: { name: string; value: ReactNode }) => (
  <div className="nw-fact">
    <span>{name}</span>
    <span className="nw-muted">{value}</span>
  </div>
);
