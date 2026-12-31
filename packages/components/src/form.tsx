import type {
  FormField,
  FormValue,
  FormValues,
  HeldAction,
} from '@nightwatch/shared';
import { formAnswers } from '@nightwatch/shared';
import { useId, useState } from 'react';
import { Button, Buttons, Fact, Menu, TextField, Well } from './ui.tsx';

/** What is in a field while it's being filled in. Pickers give text. */
type Draft = string | string[];

function draftOf(field: FormField, value: FormValue | undefined): Draft {
  if (field.type === 'choices') return Array.isArray(value) ? value : [];
  if (value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  return String(value);
}

function valueOf(field: FormField, draft: Draft): FormValue | undefined {
  if (Array.isArray(draft)) return draft.length ? draft : undefined;
  if (draft === '') return undefined;
  switch (field.type) {
    case 'number':
      return Number(draft);
    case 'yes-no':
      return draft === 'yes';
    default:
      return draft;
  }
}

function Control(props: {
  field: FormField;
  id: string;
  draft: Draft;
  onChange: (draft: Draft) => void;
}) {
  const { field, id, draft, onChange } = props;
  const text = Array.isArray(draft) ? '' : draft;
  const shared = {
    id,
    required: field.required,
    value: text,
  };
  switch (field.type) {
    case 'choice':
    case 'yes-no': {
      const choices = field.type === 'choice' ? field.choices : ['yes', 'no'];
      return (
        <Menu
          {...shared}
          onChange={event => {
            onChange(event.target.value);
          }}
        >
          <option value="">Choose</option>
          {choices.map(choice => (
            <option key={choice} value={choice}>
              {field.type === 'choice'
                ? choice
                : choice === 'yes'
                  ? 'Yes'
                  : 'No'}
            </option>
          ))}
        </Menu>
      );
    }
    case 'choices': {
      const picked = Array.isArray(draft) ? draft : [];
      return (
        <div className="nw-form-choices">
          {field.choices.map(choice => (
            <label key={choice}>
              <input
                type="checkbox"
                checked={picked.includes(choice)}
                onChange={({ target }) => {
                  onChange(
                    target.checked
                      ? [...picked, choice]
                      : picked.filter(one => one !== choice),
                  );
                }}
              />
              {choice}
            </label>
          ))}
        </div>
      );
    }
    default:
      return (
        <TextField
          {...shared}
          type={field.type}
          step={field.type === 'number' ? 'any' : undefined}
          onChange={event => {
            onChange(event.target.value);
          }}
        />
      );
  }
}

/** Several things to fill in. */
export function FormBody(props: {
  held: HeldAction;
  open: boolean;
  busy: boolean | undefined;
  onFill: (values: FormValues) => void;
  onDecline: () => void;
}) {
  const { held, open, busy, onFill, onDecline } = props;
  const { fields, values } = held.form ?? { fields: [] };
  const id = useId();
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(
      fields.map(field => [field.name, draftOf(field, values?.[field.name])]),
    ),
  );
  if (!open)
    return values && Object.keys(values).length > 0 ? (
      <Well>
        {formAnswers({ fields, values }).map(({ name, value }) => (
          <Fact key={name} name={name} value={value} />
        ))}
      </Well>
    ) : null;
  return (
    <form
      className="nw-form"
      aria-label={held.title}
      onSubmit={event => {
        event.preventDefault();
        if (busy) return;
        onFill(
          Object.fromEntries(
            fields.flatMap(field => {
              const value = valueOf(field, drafts[field.name] ?? '');
              return value === undefined ? [] : [[field.name, value]];
            }),
          ),
        );
      }}
    >
      {fields.map((field, at) => {
        const label = (
          <>
            {field.label}
            {!field.required && <span className="nw-muted"> (optional)</span>}
          </>
        );
        const control = (
          <Control
            field={field}
            id={`${id}-${at}`}
            draft={drafts[field.name] ?? ''}
            onChange={draft => {
              setDrafts(before => ({ ...before, [field.name]: draft }));
            }}
          />
        );
        return field.type === 'choices' ? (
          <fieldset key={field.name}>
            <legend>{label}</legend>
            {control}
          </fieldset>
        ) : (
          <div key={field.name}>
            <label htmlFor={`${id}-${at}`}>{label}</label>
            {control}
          </div>
        );
      })}
      <Buttons>
        <Button kind="main" type="submit" disabled={busy} data-approve>
          {held.verb.one}
        </Button>
        <Button kind="quiet" disabled={busy} onClick={onDecline}>
          Not now
        </Button>
      </Buttons>
    </form>
  );
}
