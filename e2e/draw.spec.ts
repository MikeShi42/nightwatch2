import electron from 'electron';
import { compile, HiddenBrowser, systemClock } from '@nightwatch/daemon';
import { pageColors } from '@nightwatch/shared';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { expect, test as base } from '@playwright/test';
import { lookAt, seenInWords } from '../packages/daemon/src/made/look.ts';

/** The real hidden browser, drawing what an agent wrote. */
const test = base.extend<{
  look: (body: string, before?: string) => ReturnType<typeof lookAt>;
}>({
  // eslint-disable-next-line no-empty-pattern
  look: async ({}, use, info) => {
    const browser = new HiddenBrowser({
      clock: systemClock,
      program: electron as unknown as string,
      script: fileURLToPath(
        new URL('../packages/app/dist/browser.cjs', import.meta.url),
      ),
      folder: info.outputPath('browser'),
    });
    await use((body, before = '') =>
      lookAt(
        browser.draw,
        [{ component: 'Mine', params: {} }],
        { Mine: compile(`function Mine() { ${before} return ${body}; }`) },
        true,
      ),
    );
    browser.close();
  },
});

test('says when text can’t be read on the background it was given', async ({
  look,
}) => {
  const seen = await look(
    `<div style={{ background: '#ffffff', padding: 12 }}><b>SFO</b> <span style={{ color: '#999' }}>seen today</span></div>`,
  );
  expect(seen.bad).toHaveLength(2);
  expect(seen.bad[0]).toContain('“SFO”: can’t be read, #efeff1 on #ffffff');
  expect(seen.bad[0]).toContain('the page’s own color');
  expect(seen.bad[1]).toContain('“seen today”');
  expect(
    Buffer.from(seen.picture ?? '', 'base64')
      .subarray(1, 4)
      .toString(),
  ).toBe('PNG');
});

test('finds nothing wrong with a card in the colors it was given', async ({
  look,
}) => {
  const seen =
    await look(`<div style={{ background: 'var(--panel)', border: '1px solid var(--line)', padding: 12 }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}>
      <span><b>Vietnam Airlines one-stop</b><span style={{ color: 'var(--muted)' }}> · Vietnam Airlines · Mar 31 – Apr 14, and a few more words that have to wrap</span></span>
      <b style={{ color: 'var(--good)' }}>$740</b>
    </div>
    <span style={{ background: 'var(--accent)', color: 'var(--on-accent)', padding: '2px 8px', borderRadius: 8 }}>1 stop</span>
    <Bars title="Fares" rows={[{ name: 'United', value: 3, plan: 2, note: 'over' }]} />
    <Line title="Price" points={[{ name: 'May', value: 3 }, { name: 'June', value: 5 }]} />
    <svg viewBox="0 0 200 40"><rect width="200" height="40" fill="var(--accent)" /><text x="10" y="25" fill="var(--on-accent)">Shanghai</text></svg>
  </div>`);
  expect(seen).toMatchObject({ bad: [], minor: [] });
  expect(seenInWords(seen)).toContain('Nothing overlaps');
});

test('a color of its own is noticed where it fails, in the light', async ({
  look,
}) => {
  const seen = await look(`<p style={{ color: '#efeff1' }}>Cheapest</p>`);
  expect(seen.bad).toEqual([]);
  expect(seen.minor).toHaveLength(1);
  expect(seen.minor[0]).toContain('With light colors, “Cheapest”');
});

test('sees what overlaps, is cut off, touches, or leaves the page', async ({
  look,
}) => {
  const { bad, minor } = await look(`<div>
    <div style={{ position: 'relative', height: 30 }}><span style={{ position: 'absolute' }}>layover 18h</span><span style={{ position: 'absolute', left: 20 }}>MNL</span></div>
    <div style={{ width: 80, overflow: 'hidden', whiteSpace: 'nowrap' }}>China Eastern to Shenzhen</div>
    <div style={{ display: 'flex' }}><span style={{ background: 'var(--panel)', padding: '0 8px' }}>layover 2h</span><span>HKG</span></div>
    <div style={{ whiteSpace: 'nowrap', width: 900, textAlign: 'right' }}>Far away</div>
    <div style={{ display: 'flex', justifyContent: 'space-between', whiteSpace: 'nowrap', width: 500 }}><span>Near</span><span>Farther</span></div>
  </div>`);
  expect(bad).toEqual([
    expect.stringContaining('“layover 18h” is drawn over “MNL”'),
    expect.stringContaining('“Far away”: goes past the edge'),
  ]);
  expect(minor).toEqual([
    expect.stringContaining('“China Eastern to Shenzhen”: is cut off'),
    expect.stringContaining('“HKG” touches the box around “layover 2h”'),
    expect.stringContaining('In a narrow window, “Farther”: goes past'),
  ]);
});

test('hears about what breaks only once drawn, and what draws nothing', async ({
  look,
}) => {
  expect(
    await look(
      '<p>Hi</p>',
      `useEffect(() => { throw new Error('No month'); });`,
    ),
  ).toMatchObject({ broken: 'Mine: Error: No month' });
  expect((await look('null')).bad).toEqual([
    expect.stringContaining('Nothing can be seen'),
  ]);
});

test('gives up on code that never ends, and draws the next one', async ({
  look,
}) => {
  const stuck = await look('<p>Hi</p>', 'useEffect(() => { for (;;); }, []);');
  expect(stuck.unseen).toContain('too long');
  expect((await look('<p>Hi</p>')).bad).toEqual([]);
});

test('reaches nothing while it is drawn', async ({ look }) => {
  const hits: string[] = [];
  const site = createServer((request, response) => {
    hits.push(request.url ?? '');
    response.end('hello');
  });
  await new Promise<void>(resolve => {
    site.listen(0, '127.0.0.1', resolve);
  });
  const at = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  const seen = await look(
    '<p>{said}</p>',
    `const [said, setSaid] = useState('Waiting');
    useEffect(() => {
      new Image().src = '${at}/image';
      navigator.sendBeacon('${at}/beacon', 'x');
      fetch('${at}/fetch').then(() => setSaid('ran'), () => setSaid('blocked'));
      window.open('${at}/popup');
      window.location.href = '${at}/leave';
    }, []);`,
  );
  expect(seen.unseen).toBeUndefined();
  expect(hits).toEqual([]);
  site.close();
});

test('every color has a value in both looks', () => {
  expect(Object.keys(pageColors.light)).toEqual(Object.keys(pageColors.dark));
});
