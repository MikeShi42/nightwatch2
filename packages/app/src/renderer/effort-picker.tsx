import { UnstyledButton } from '@mantine/core';
import { Chevron } from '@nightwatch/components';
import type { ModelEffort } from '@nightwatch/shared';
import { useId, useRef } from 'react';

const labels: Record<ModelEffort, string> = {
  off: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
};

export function EffortPicker({
  levels,
  effort,
  disabled,
  inChat = false,
  onChange,
}: {
  levels: ModelEffort[];
  effort: ModelEffort | undefined;
  disabled: boolean;
  inChat?: boolean;
  onChange: (level: ModelEffort | undefined) => void;
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const label = effort ? labels[effort] : 'Default';
  return (
    <>
      <UnstyledButton
        type="button"
        className="effort-trigger"
        aria-label={`Reasoning effort, ${label}`}
        popoverTarget={id}
        disabled={disabled}
      >
        {inChat ? `Effort · ${label}` : label}
        <Chevron open={false} />
      </UnstyledButton>
      <div
        ref={menu}
        id={id}
        popover="auto"
        className={inChat ? 'effort-menu effort-menu-up' : 'effort-menu'}
        role="group"
        aria-labelledby={`${id}-label`}
      >
        <div className="effort-menu-label" id={`${id}-label`}>
          Reasoning effort
        </div>
        {[undefined, ...levels].map(level => (
          <UnstyledButton
            type="button"
            key={level ?? 'default'}
            aria-pressed={level === effort}
            onClick={() => {
              menu.current?.hidePopover();
              if (level !== effort) onChange(level);
            }}
          >
            {level ? labels[level] : 'Default'}
            {level === effort && <span aria-hidden="true">✓</span>}
          </UnstyledButton>
        ))}
      </div>
    </>
  );
}
