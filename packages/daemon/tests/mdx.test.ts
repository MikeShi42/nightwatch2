import { expect, test } from 'vitest';
import { readMdx } from '../src/made/mdx.ts';

const problemsOf = (body: string) =>
  readMdx(body).problems.map(({ line, text }) => `${line}: ${text}`);

test('a page is split into its words and components, in order', () => {
  const { parts, problems } = readMdx(`## Fares

March is **cheapest**.

<Bars
  title="Round trip, it’s per person"
  rows={[
    { name: "It's > $900 {now}", value: 986 },
    { name: 'April', "value": -1.5, note: \`a "b"\` },
  ]}
/>
## Straight after a component

<Stats items={[{ name: "Stops", value: 2 }]}></Stats>
<Line points={[]} dashed wide={false} />

The end.`);
  expect(problems).toEqual([]);
  expect(parts).toEqual([
    { line: 1, block: '## Fares\n\nMarch is **cheapest**.' },
    {
      line: 5,
      block: {
        component: 'Bars',
        params: {
          title: 'Round trip, it’s per person',
          rows: [
            { name: "It's > $900 {now}", value: 986 },
            { name: 'April', value: -1.5, note: 'a "b"' },
          ],
        },
      },
    },
    { line: 12, block: '## Straight after a component' },
    {
      line: 14,
      block: {
        component: 'Stats',
        params: { items: [{ name: 'Stops', value: 2 }] },
      },
    },
    {
      line: 15,
      block: {
        component: 'Line',
        params: { points: [], dashed: true, wide: false },
      },
    },
    { line: 17, block: 'The end.' },
  ]);
});

test('ordinary words with < and { in them stay words', () => {
  for (const body of [
    'Takes <3 hours, for <$50, if a < b.',
    'A stray { or } or {name}.',
    'Write `<Bars rows={[]} />` to draw bars.',
    '```jsx\n<Bars rows={[]} />\n```',
    '~~~\n<Bars>\n~~~\nand more',
    'An escaped \\<Bars> tag, and <b>raw</b>.',
    'See <https://fares.example/a>.',
    'Import duties are high.\n\nexport prices fell.',
    '["Quoted" title](https://fares.example/) says so.',
    '[ ] Book the train',
  ])
    expect(readMdx(body)).toEqual({
      parts: [{ line: 1, block: body }],
      problems: [],
    });
});

test('only plain values are taken, and nothing runs', () => {
  for (const given of [
    'rows={rows}',
    'rows={load()}',
    'rows={[...others]}',
    'rows={{ ...others }}',
    'rows={{ [key]: 1 }}',
    'rows={{ get a() { return 1; } }}',
    'rows={() => 1}',
    'rows={1 + 1}',
    'rows={`${name}`}',
    'rows={/a/}',
    'rows={<b>1</b>}',
    '{...rows}',
  ]) {
    const [problem] = problemsOf(`Fine.\n\n<Bars ${given} />`);
    expect(problem, given).toMatch(/^3: Bars: .*plain values/);
  }
  expect(problemsOf("import { Bars } from './bars';\n\nHi")[0]).toMatch(
    /^1: .*import/i,
  );
  expect(problemsOf('Hi\n\nexport const a = 1;')[0]).toMatch(/^3: .*export/i);
});

test('what is wrong is named with its line', () => {
  expect(problemsOf('Hi\n\n<Bars rows={[1, 2 />\n\nMore')[0]).toMatch(
    /^3: Bars: .*never closed/,
  );
  expect(problemsOf('Hi\n\n<Bars\n  rows={[1,, }]}\n/>')[0]).toMatch(
    /^4: Bars: /,
  );
  expect(problemsOf('<Note>Some words</Note>')[0]).toMatch(
    /^1: Note: .*nothing inside/,
  );
  expect(problemsOf('<Stats items={[]}>\n\nMore')[0]).toMatch(
    /^1: Stats: .*\/>/,
  );
  // One mistake doesn't hide the next.
  expect(problemsOf('<Bars a={b} />\n<Line a={b} />')).toHaveLength(2);
});

test('a list written as JSON is refused, even with a bracket too many', () => {
  for (const body of [
    '["## Fares\\n\\nCheap."]',
    '["## Fares\\n\\nCheap."])',
    '[\n  {"component": "Bars"}]',
    '{"body": "Hi"}',
  ])
    expect(problemsOf(body)[0]).toMatch(/^1: .*JSON/);
});
