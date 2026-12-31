/** One thing to fill in. */
export type FormField = {
  /** What its value is kept under. */
  name: string;
  label: string;
  required: boolean;
} & (
  | { type: 'text' | 'number' | 'date' | 'yes-no' }
  /** Pick one, or any number. */
  | { type: 'choice' | 'choices'; choices: string[] }
);
export type FormValue = string | number | boolean | string[];
export type FormValues = Record<string, FormValue>;

export interface Form {
  fields: FormField[];
  /** What the user filled in. */
  values?: FormValues;
}

function isDate(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  // One that isn't in the calendar is invalid, or turns into another day.
  const date = new Date(`${text}T00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text
  );
}

/** What is wrong with a value, as the end of "Budget …". */
function wrong(field: FormField, value: FormValue): string | null {
  switch (field.type) {
    case 'text':
      return typeof value === 'string' ? null : 'has to be text';
    case 'number':
      return Number.isFinite(value) ? null : 'has to be a number';
    case 'date':
      return typeof value === 'string' && isDate(value)
        ? null
        : 'has to be a date';
    case 'yes-no':
      return typeof value === 'boolean' ? null : 'has to be yes or no';
    case 'choice':
      return typeof value === 'string' && field.choices.includes(value)
        ? null
        : 'has to be one of the choices';
    case 'choices':
      return Array.isArray(value) &&
        new Set(value).size === value.length &&
        value.every(one => field.choices.includes(one))
        ? null
        : 'has to be from the choices';
  }
}

const valueIn = (values: FormValues, name: string) =>
  Object.hasOwn(values, name) ? values[name] : undefined;

/** The values with what was left empty taken out. Says what isn't right. */
export function checkForm(fields: FormField[], values: FormValues): FormValues {
  const known = new Set(fields.map(({ name }) => name));
  for (const name of Object.keys(values))
    if (!known.has(name)) throw new Error(`“${name}” isn’t asked for.`);
  return Object.fromEntries(
    fields.flatMap((field): [string, FormValue][] => {
      const value = valueIn(values, field.name);
      if (
        value === undefined ||
        value === '' ||
        (Array.isArray(value) && !value.length)
      ) {
        if (field.required) throw new Error(`Fill in “${field.label}”.`);
        return [];
      }
      const problem = wrong(field, value);
      if (problem) throw new Error(`“${field.label}” ${problem}.`);
      return [[field.name, value]];
    }),
  );
}

const inWords = (value: FormValue) => {
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
};

/** What was filled in, by the labels the user saw. */
export const formAnswers = ({ fields, values = {} }: Form) =>
  fields.flatMap(({ name, label }) => {
    const value = valueIn(values, name);
    return value === undefined ? [] : [{ name: label, value: inWords(value) }];
  });
