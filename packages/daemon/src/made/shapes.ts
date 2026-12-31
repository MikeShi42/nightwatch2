import { toJsonSchema } from '@valibot/to-json-schema';
import * as v from 'valibot';

interface Shape {
  type?: string;
  const?: unknown;
  properties?: Record<string, Shape>;
  additionalProperties?: Shape | false;
  required?: string[];
  items?: Shape;
  anyOf?: Shape[];
}

/** What a schema takes, as the type an agent would write for it. */
export function inWords(schema: v.GenericSchema): string {
  const say = (shape: Shape): string => {
    const { type, properties = {}, required = [], items, anyOf } = shape;
    if (anyOf) return anyOf.map(say).join(' | ');
    if ('const' in shape) return JSON.stringify(shape.const);
    if (type === 'array') {
      const each = items ? say(items) : 'unknown';
      return items?.anyOf ? `(${each})[]` : `${each}[]`;
    }
    if (type === 'object') {
      if (shape.additionalProperties)
        return `Record<string, ${say(shape.additionalProperties)}>`;
      return `{${Object.entries(properties)
        .map(
          ([name, inner]) =>
            `${name}${required.includes(name) ? '' : '?'}: ${say(inner)}`,
        )
        .join(', ')}}`;
    }
    return type ?? 'unknown';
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
