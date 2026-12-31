import { pageColors, readShape, shapeProblem } from '@nightwatch/shared';
import * as v from 'valibot';
import { expect, test } from 'vitest';
import { inWords, misfit } from '../src/made/shapes.ts';

const fits = (type: string, value: unknown) =>
  misfit(readShape(type), value) === null;

test('reads lists, objects, choices and what can be left out', () => {
  const type = `{
    name: string, 'size': number
    kind: "one-way" | 'round trip' | 3 | null;
    tags?: Array<string>;
    grid: number[][];
    either: (string | number)[];
    prices: Record<string, number>;
    days: { events: { title: string; done: boolean }[] }[]
  }`;
  const value = {
    name: 'a',
    size: 1,
    kind: 'round trip',
    grid: [[1], [2, 3]],
    either: ['a', 1],
    prices: { SFO: 3 },
    days: [{ events: [{ title: 'x', done: true }] }],
  };
  expect(fits(type, value)).toBe(true);
  expect(fits(type, { ...value, kind: 'both' })).toBe(false);
  expect(fits(type, { ...value, extra: 1 })).toBe(false);
  expect(fits(type, { ...value, days: [{ events: [{ title: 1 }] }] })).toBe(
    false,
  );
  // What it says back reads the same way.
  const said = inWords(readShape(type));
  expect(inWords(readShape(said))).toBe(said);
  expect(said).toContain('either: (string | number)[]');
  expect(said).toContain('prices: Record<string, number>');
});

test('comments say what a field is for, before it or after it', () => {
  const { entries } = readShape(`{
    // Where from
    from: string;
    to: string; // Where to
    /* In dollars */ price?: number;
  }`) as v.ObjectSchema<Record<string, v.GenericSchema>, undefined>;
  const about = (name: string) => {
    const field = entries[name];
    return (
      field &&
      v.getDescription(
        'wrapped' in field ? (field.wrapped as v.GenericSchema) : field,
      )
    );
  };
  expect(about('from')).toBe('Where from');
  expect(about('to')).toBe('Where to');
  expect(about('price')).toBe('In dollars');
});

test.each([
  ['string', 'Start with {'],
  ['{ a: any }', 'Say what is in it'],
  ['{ a: Fare[] }', 'There is no type Fare'],
  ['{ a: string | undefined }', 'Put ? after the name'],
  ['{ a: string', 'never closed'],
  ['{ a string }', 'There should be a : after a'],
  ['{ a: }', 'There is no type }'],
  ['{ a: { b: ', 'ends too soon'],
  ['{ a: string } x', 'Nothing can come after'],
  ['{ a: string & number }', 'can’t read “&'],
  [`{ a: ${'('.repeat(50)}`, 'too deep'],
])('says what is wrong with %s', (type, words) => {
  expect(shapeProblem(type)).toContain(words);
});

test('every text color can be read on every background, dark and light', () => {
  const light = (hex: string) =>
    [1, 3, 5]
      .map(at => parseInt(hex.slice(at, at + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, at) => sum + c * ([0.2126, 0.7152, 0.0722][at] ?? 0), 0);
  const ratio = (a: string, b: string) => {
    const [low = 0, high = 0] = [light(a), light(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  };
  for (const colors of Object.values(pageColors)) {
    for (const text of [
      ...(['--text', '--soft', '--muted', '--accent'] as const),
      ...(['--good', '--warn', '--bad'] as const),
    ])
      for (const under of ['--page', '--panel'] as const)
        expect(ratio(colors[text], colors[under])).toBeGreaterThan(4.5);
    expect(ratio(colors['--on-accent'], colors['--accent'])).toBeGreaterThan(
      4.5,
    );
  }
});
