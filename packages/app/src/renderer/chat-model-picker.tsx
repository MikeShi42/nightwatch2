import { Button, Chevron, Menu } from '@nightwatch/components';
import type {
  AppState,
  ModelChoice,
  ModelGroup,
  ModelList,
  ModelRef,
} from '@nightwatch/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { FEW, modelInWords } from './models.tsx';

/** Switches between models that are ready to use. Settings has the rest. */
export function ChatModelPicker({
  model,
  list,
  switching,
  disabled,
  settings,
  onOpen,
  onChange,
  onSettings,
}: {
  model: AppState['model'];
  list: ModelList | null;
  /** The name of the model that is being opened. */
  switching: string | null;
  disabled: boolean;
  settings: boolean;
  onOpen: () => void;
  onChange: (ref: ModelRef, label: string) => void;
  onSettings: () => void;
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const label = switching ? `Switching to ${switching}…` : modelInWords(model);
  const Trigger = settings ? Menu.Trigger : Button;
  const loaded = list !== null;
  const isCurrent = (group: ModelGroup, choice: ModelChoice) =>
    model?.provider === group.provider && model.id === choice.id;
  const groups = (list?.groups ?? [])
    .filter(group => group.signedIn)
    .map(group => {
      const ready = group.models.filter(({ ready }) => ready === 'yes');
      const featured = ready.filter(choice => choice.featured);
      const few = featured.length ? featured : ready.slice(0, FEW);
      return {
        group,
        // Cloud catalogs are long. What's on this Mac was put there on purpose.
        choices: group.models.filter(
          choice =>
            isCurrent(group, choice) ||
            (group.cloud ? few : ready).includes(choice),
        ),
      };
    })
    .filter(({ choices }) => choices.length);

  useEffect(() => {
    if (!open || !loaded) return;
    const current =
      menu.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ??
      menu.current?.querySelector('button');
    current?.focus();
  }, [open, loaded]);

  return (
    <>
      <Trigger
        className="model-trigger"
        aria-label={`Model, ${label}`}
        title={label}
        popoverTarget={id}
        aria-disabled={disabled}
        onClick={event => {
          if (disabled) event.preventDefault();
        }}
      >
        <span className="nw-line">{label}</span>
        {!settings && <Chevron open={false} />}
      </Trigger>
      <div
        ref={menu}
        id={id}
        popover="auto"
        className="effort-menu effort-menu-up model-menu"
        role="group"
        aria-label="Model"
        onToggle={event => {
          const opened = event.newState === 'open';
          setOpen(opened);
          if (opened) onOpen();
        }}
        onKeyDown={event => {
          const buttons = [...event.currentTarget.querySelectorAll('button')];
          const at = buttons.findIndex(
            button => button === document.activeElement,
          );
          const next = {
            ArrowDown: (at + 1) % buttons.length,
            ArrowUp: (Math.max(at, 0) - 1 + buttons.length) % buttons.length,
            Home: 0,
            End: buttons.length - 1,
          }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          buttons[next]?.focus();
        }}
      >
        <div className="effort-menu-label">Used for every agent</div>
        {!loaded && <div className="effort-menu-label">Finding models…</div>}
        {groups.map(({ group, choices }) => (
          <div key={group.provider} role="group" aria-label={group.name}>
            <div className="effort-menu-label">
              {group.cloud ? `${group.name}, in the cloud` : group.name}
            </div>
            {choices.map(choice => {
              const current = isCurrent(group, choice);
              return (
                <Button
                  kind="quiet"
                  key={choice.id}
                  aria-pressed={current}
                  onClick={() => {
                    menu.current?.hidePopover();
                    if (!current)
                      onChange(
                        { provider: group.provider, id: choice.id },
                        choice.label,
                      );
                  }}
                >
                  <span>{choice.label}</span>
                  {current && (
                    <span className="effort-current" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </Button>
              );
            })}
          </div>
        ))}
        <Button
          kind="quiet"
          className="model-menu-more"
          onClick={() => {
            menu.current?.hidePopover();
            onSettings();
          }}
        >
          More in Settings
        </Button>
      </div>
    </>
  );
}
