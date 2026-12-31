import type { MadeInput } from '@nightwatch/shared';
import { toJsonSchema } from '@valibot/to-json-schema';
import * as v from 'valibot';

const kinds = {
  text: v.string(),
  number: v.number(),
  yes_no: v.boolean(),
  text_list: v.array(v.string()),
  number_list: v.array(v.number()),
};

type Declared = Omit<MadeInput, 'columns'> & { columns?: MadeInput['columns'] };

/** What a tool or component said it takes, as something to check with. */
export const declared = (
  inputs: Declared[],
): v.GenericSchema<Record<string, unknown>> =>
  v.strictObject(
    Object.fromEntries(
      inputs.map(({ name, kind, about, optional, columns = [] }) => {
        const kept: v.GenericSchema =
          kind === 'rows' ? v.array(declared(columns)) : kinds[kind];
        const told = about ? v.pipe(kept, v.description(about)) : kept;
        return [name, optional ? v.optional(told) : told];
      }),
    ),
  );

/** Rows of anything would check nothing. */
export function undeclared(inputs: MadeInput[]): string | null {
  const vague = inputs.filter(
    ({ kind, columns }) => kind === 'rows' && !columns.length,
  );
  return vague.length
    ? `Say what is in each of ${vague.map(({ name }) => name).join(', ')} with columns.`
    : null;
}

interface Shape {
  type?: string;
  properties?: Record<string, Shape>;
  required?: string[];
  items?: Shape;
  anyOf?: Shape[];
}

/** What a schema takes in few words, such as {rows: [{name: text}]}. */
export function inWords(schema: v.GenericSchema): string {
  const say = (shape: Shape): string => {
    const { type, properties = {}, required = [], items, anyOf } = shape;
    if (anyOf) return anyOf.map(say).join(' or ');
    if (type === 'array') return `[${items ? say(items) : 'anything'}]`;
    if (type === 'object')
      return `{${Object.entries(properties)
        .map(
          ([name, inner]) =>
            `${name}${required.includes(name) ? '' : '?'}: ${say(inner)}`,
        )
        .join(', ')}}`;
    if (type === 'string') return 'text';
    return type === 'boolean' ? 'true or false' : (type ?? 'anything');
  };
  return say(toJsonSchema(schema, { errorMode: 'ignore' }) as Shape);
}

/** What is wrong with a value and where, or null if it fits. */
export function misfit(schema: v.GenericSchema, value: unknown): string | null {
  const { issues } = v.safeParse(schema, value);
  if (!issues) return null;
  const wrong = issues
    .slice(0, 5)
    .map(issue => `${v.getDotPath(issue) ?? 'It'}: ${issue.message}`);
  return `${wrong.join('. ')}. It takes ${inWords(schema)}.`;
}
