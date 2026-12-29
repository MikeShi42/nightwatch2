import { Button as MantineButton, Input, Paper } from '@mantine/core';
import type { AgentIconValue } from '@nightwatch/shared';
import type {
  ButtonHTMLAttributes,
  ComponentPropsWithRef,
  ReactNode,
} from 'react';
import { AgentIcon } from './icons.tsx';

export function Button({
  kind = 'plain',
  ...rest
}: {
  kind?: 'main' | 'plain' | 'quiet' | 'allow';
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <MantineButton
      type="button"
      {...rest}
      className={`nw-button nw-${kind}`}
      classNames={{ inner: 'nw-button-content', label: 'nw-button-content' }}
    />
  );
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
    <Paper component="section" className="nw-card" aria-label={title}>
      <div className="nw-card-head">
        <AgentIcon icon={icon} size={22} />
        <div className="nw-grow">
          <div className="nw-strong">{title}</div>
          {note && <div className="nw-note">{note}</div>}
        </div>
        {aside}
      </div>
      {children}
    </Paper>
  );
}

export const Well = ({
  children,
  label,
}: {
  children: ReactNode;
  label?: string;
}) => (
  <Paper
    className="nw-well"
    role={label ? 'group' : undefined}
    aria-label={label}
  >
    {children}
  </Paper>
);

export const Fact = ({ name, value }: { name: string; value: ReactNode }) => (
  <div className="nw-fact">
    <span>{name}</span>
    <span className="nw-muted">{value}</span>
  </div>
);

const fieldWrapper = { className: 'nw-field-wrapper' };

export function Field({ size, ...props }: ComponentPropsWithRef<'input'>) {
  return (
    <Input
      {...props}
      inputSize={size === undefined ? undefined : String(size)}
      wrapperProps={fieldWrapper}
    />
  );
}

export function TextArea(props: ComponentPropsWithRef<'textarea'>) {
  return <Input component="textarea" {...props} wrapperProps={fieldWrapper} />;
}

export function SelectField(
  props: Omit<ComponentPropsWithRef<'select'>, 'size'>,
) {
  return <Input component="select" {...props} wrapperProps={fieldWrapper} />;
}
