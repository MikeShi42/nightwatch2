import * as v from 'valibot';

/**
 * What a tool or component takes, written the way a TypeScript type is. A
 * model writes these well, and lists and objects can sit inside each other as
 * deep as they need to.
 */

interface Token {
  text: string;
  at: number;
  /** A comment is about what comes after it, or before it on the same line. */
  note?: { text: string; trailing: boolean };
}

const TOKENS =
  /(\s+)|(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|[A-Za-z_$][\w$]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|-?\d+(?:\.\d+)?|[{}[\]()<>|?:;,]/y;
const NAME = /^[A-Za-z_]\w{0,40}$/;
const MOST_DEEP = 12;

function tokens(text: string): Token[] {
  const found: Token[] = [];
  let line = 0;
  for (let at = 0; at < text.length; at = TOKENS.lastIndex) {
    TOKENS.lastIndex = at;
    const match = TOKENS.exec(text);
    if (!match) throw new Error(`I can’t read “${text.slice(at, at + 20)}”.`);
    const [all, space, comment] = match;
    if (space?.includes('\n')) line = found.length;
    if (space) continue;
    found.push({
      text: all,
      at,
      ...(comment && {
        note: {
          text: comment
            .replaceAll(/^\/\*+|\*+\/$|^\/\/|^\s*\*(?!\/)/gm, '')
            .replaceAll(/\s+/g, ' ')
            .trim(),
          trailing: found.length > line,
        },
      }),
    });
  }
  return found;
}

const isText = (token: string) => /^["']/.test(token);
const textIn = (token: string) => token.slice(1, -1).replaceAll(/\\(.)/g, '$1');

class Reader {
  #all: Token[];
  #next = 0;
  #deep = 0;

  constructor(text: string) {
    this.#all = tokens(text);
  }

  #skipNotes() {
    while (this.#all[this.#next]?.note) this.#next++;
  }
  #peek() {
    this.#skipNotes();
    return this.#all[this.#next]?.text;
  }
  #take() {
    const text = this.#peek();
    this.#next++;
    return text;
  }
  #has(text: string) {
    if (this.#peek() !== text) return false;
    this.#next++;
    return true;
  }
  #need(text: string, where: string) {
    const got = this.#peek();
    if (!this.#has(text))
      throw new Error(
        `There should be a ${text} ${where}, not ${got ?? 'the end'}.`,
      );
  }

  whole(): v.GenericSchema<Record<string, unknown>> {
    if (this.#peek() !== '{')
      throw new Error('Start with { and give each input a name.');
    const shape = this.#fields();
    const more = this.#peek();
    if (more)
      throw new Error(`Nothing can come after the last }, but ${more} does.`);
    return shape;
  }

  #type(): v.GenericSchema {
    if (++this.#deep > MOST_DEEP) throw new Error('That goes too deep.');
    this.#has('|');
    const choices = [this.#listed()];
    while (this.#has('|')) choices.push(this.#listed());
    this.#deep--;
    const [only] = choices;
    return choices.length === 1 && only ? only : v.union(choices);
  }

  #listed(): v.GenericSchema {
    let shape = this.#one();
    while (this.#has('[')) {
      this.#need(']', 'after [');
      shape = v.array(shape);
    }
    return shape;
  }

  #one(): v.GenericSchema {
    if (this.#peek() === '{') return this.#fields();
    const word = this.#take();
    if (word === undefined) throw new Error('It ends too soon.');
    if (isText(word)) return v.literal(textIn(word));
    if (/^-?\d/.test(word)) return v.literal(Number(word));
    switch (word) {
      case 'string':
        return v.string();
      case 'number':
        return v.number();
      case 'boolean':
        return v.boolean();
      case 'true':
      case 'false':
        return v.literal(word === 'true');
      case 'null':
        return v.null();
      case '(': {
        const shape = this.#type();
        this.#need(')', 'to close the (');
        return shape;
      }
      case 'Array': {
        this.#need('<', 'after Array');
        const shape = this.#type();
        this.#need('>', 'to close Array<');
        return v.array(shape);
      }
      case 'Record': {
        this.#need('<', 'after Record');
        this.#need('string', 'as the key of a Record');
        this.#need(',', 'after the key of a Record');
        const shape = this.#type();
        this.#need('>', 'to close Record<');
        return v.record(v.string(), shape);
      }
      case 'any':
      case 'unknown':
      case 'object':
        throw new Error(
          `Say what is in it instead of ${word}, such as { name: string }[].`,
        );
      case 'undefined':
        throw new Error(
          'Put ? after the name of what can be left out, instead of undefined.',
        );
      default:
        throw new Error(
          `There is no type ${word}. Use string, number, boolean, "a" | "b", [] for lists, and { } for objects, written out in place.`,
        );
    }
  }

  #fields(): v.GenericSchema<Record<string, unknown>> {
    this.#need('{', 'here');
    const fields: {
      name: string;
      shape: v.GenericSchema;
      optional: boolean;
      about: string;
    }[] = [];
    let about = '';
    for (;;) {
      // Comments can say what a field is for, so they are kept.
      for (let note; (note = this.#all[this.#next]?.note); this.#next++) {
        const last = fields.at(-1);
        if (note.trailing && last)
          last.about = `${last.about} ${note.text}`.trim();
        else about = `${about} ${note.text}`.trim();
      }
      if (this.#has('}')) break;
      const word = this.#take();
      if (word === undefined) throw new Error('A { is never closed.');
      const name = isText(word) ? textIn(word) : word;
      if (!NAME.test(name))
        throw new Error(`${word} can’t be a name. Use letters, numbers and _.`);
      const optional = this.#has('?');
      this.#need(':', `after ${name}`);
      fields.push({ name, optional, about, shape: this.#type() });
      about = '';
      const next = this.#all[this.#next]?.text;
      if (next === ',' || next === ';') this.#next++;
    }
    return v.strictObject(
      Object.fromEntries(
        fields.map(({ name, shape, optional, about: words }) => {
          const told = words ? v.pipe(shape, v.description(words)) : shape;
          return [name, optional ? v.optional(told) : told];
        }),
      ),
    );
  }
}

/** Reads such a type into something to check values with, or says what's wrong. */
export const readShape = (
  text: string,
): v.GenericSchema<Record<string, unknown>> => new Reader(text).whole();

export function shapeProblem(text: string): string | null {
  try {
    readShape(text);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}
