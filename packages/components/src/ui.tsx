import { Button as MantineButton, Input, Paper } from '@mantine/core';
import type { AgentIconValue } from '@nightwatch/shared';
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { AgentIcon } from './icons.tsx';

export function Button({
  kind = 'plain',
  className,
  ...rest
}: {
  kind?: 'main' | 'plain' | 'quiet' | 'allow';
} & ComponentPropsWithRef<'button'>) {
  return (
    <MantineButton
      type="button"
      {...rest}
      className={`nw-button nw-${kind}${className ? ` ${className}` : ''}`}
      classNames={{ inner: 'nw-button-content', label: 'nw-button-content' }}
    />
  );
}

export function Switch({
  checked,
  className,
  ...props
}: {
  checked: boolean;
} & Omit<
  ComponentPropsWithRef<'button'>,
  'role' | 'aria-checked' | 'children' | 'type'
>) {
  return (
    <button
      {...props}
      type="button"
      role="switch"
      aria-checked={checked}
      className={className ? `nw-switch ${className}` : 'nw-switch'}
    />
  );
}

function SelectMenu({ className, ...props }: ComponentPropsWithRef<'select'>) {
  return (
    <select
      {...props}
      className={className ? `nw-menu ${className}` : 'nw-menu'}
    />
  );
}

function MenuTrigger({
  className,
  ...props
}: ComponentPropsWithRef<'button'> & { popoverTarget: string }) {
  return (
    <Button
      {...props}
      className={className ? `nw-menu ${className}` : 'nw-menu'}
    />
  );
}

export const Menu = Object.assign(SelectMenu, { Trigger: MenuTrigger });

function TextInput({ className, ...props }: ComponentPropsWithRef<'input'>) {
  return (
    <input
      {...props}
      className={className ? `nw-text-field ${className}` : 'nw-text-field'}
    />
  );
}

function TextAreaInput({
  className,
  ...props
}: ComponentPropsWithRef<'textarea'>) {
  return (
    <textarea
      {...props}
      className={className ? `nw-text-field ${className}` : 'nw-text-field'}
    />
  );
}

export const TextField = Object.assign(TextInput, { Area: TextAreaInput });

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

export const Fact = ({
  name,
  value,
  stacked,
}: {
  name: string;
  value: ReactNode;
  /** Puts the value under its name, for text too long to sit beside it. */
  stacked?: boolean | undefined;
}) => (
  <div className="nw-fact" data-stacked={stacked || undefined}>
    <span>{name}</span>
    <span className="nw-muted">{value}</span>
  </div>
);

const fieldWrapper = { className: 'nw-field-wrapper' };

export function Field({
  className,
  size,
  ...props
}: ComponentPropsWithRef<'input'>) {
  return (
    <Input
      {...props}
      classNames={{ input: className }}
      inputSize={size === undefined ? undefined : String(size)}
      wrapperProps={fieldWrapper}
    />
  );
}

export function TextArea({
  className,
  ...props
}: ComponentPropsWithRef<'textarea'>) {
  return (
    <Input
      component="textarea"
      {...props}
      classNames={{ input: className }}
      wrapperProps={fieldWrapper}
    />
  );
}
