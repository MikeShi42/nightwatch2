import { AgentData, compile } from '@nightwatch/daemon';
import { startHarness, type Harness } from '@nightwatch/testkit';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

async function ready() {
  const h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  return h;
}

/** Has an agent call one tool, and gives what it heard back. */
async function use(h: Harness, name: string, args: object, agent = 'Mailroom') {
  h.model.script(agent, [{ call: name, args: { ...args } }], 'OK.');
  await h.api.send({
    agentId: agent === 'Mailroom' ? 'inbox' : agent.toLowerCase(),
    text: 'Go on.',
  });
  await h.daemon.idle();
  return h.model.heard(agent).at(-1) ?? '';
}

const counter = {
  name: 'count_senders',
  title: 'Sender counter',
  about: 'Counts emails from one sender',
  takes: '{ sender: string }',
  code: `const text = await tools.list_new_email({});
return text.split('\\n').filter(line => line.includes(input.sender)).length + ' from ' + input.sender;`,
  example: { sender: 'Priya' },
};

test('an agent builds a tool, uses it later, and it stays after a restart', async () => {
  await using h = await ready();
  expect(await use(h, 'build_tool', counter)).toContain('1 from Priya');
  await h.restart();
  expect(await use(h, 'count_senders', { sender: 'Figma' })).toContain(
    '1 from Figma',
  );
  const { built } = await h.api.agent({ agentId: 'inbox' });
  expect(built).toMatchObject([
    { kind: 'tool', title: 'Sender counter', uses: 1, error: null },
  ]);
});

test('a tool can be called right after it was built, in the same run', async () => {
  await using h = await ready();
  h.model.script(
    'Mailroom',
    [{ call: 'build_tool', args: counter }],
    [{ call: 'count_senders', args: { sender: 'Figma' } }],
    'Counted.',
  );
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  expect(h.model.heard('Mailroom').at(-1)).toContain('1 from Figma');
});

test('a tool that fails its example is not saved', async () => {
  await using h = await ready();
  expect(
    await use(h, 'build_tool', { ...counter, code: 'return nothing.here;' }),
  ).toMatch(/Not saved.*nothing/s);
  expect(
    await use(h, 'build_tool', { ...counter, name: 'read_email' }),
  ).toContain('taken');
  expect((await h.api.agent({ agentId: 'inbox' })).built).toEqual([]);
});

test('an agent sees how its tool failed, and can fix it', async () => {
  await using h = await ready();
  await use(h, 'build_tool', {
    ...counter,
    code: `if (input.sender === 'Figma') throw new Error('No Figma here'); return 'fine';`,
  });
  await use(h, 'count_senders', { sender: 'Figma' });
  h.model.script('Mailroom', turn => {
    expect(turn.system).toContain('count_senders: No Figma here');
    return 'I see.';
  });
  await h.api.send({ agentId: 'inbox', text: 'How is it going?' });
  await h.daemon.idle();
  expect(h.model.unused()).toEqual([]);
  expect(await use(h, 'build_tool', counter)).toContain('Saved');
  const [tool] = (await h.api.agent({ agentId: 'inbox' })).built;
  expect(tool).toMatchObject({
    error: null,
    versions: [{ current: true }, {}],
  });
  // Going back is as easy.
  await h.api.restoreBuilt({
    agentId: 'inbox',
    versionId: tool?.versions[1]?.id ?? 0,
  });
  expect((await h.api.agent({ agentId: 'inbox' })).built[0]?.code).toContain(
    'No Figma here',
  );
});

test('code can do no more than the agent itself', async () => {
  await using h = await ready();
  const send = `return await tools.reply_email({ replies: [{ id: '1', body: 'Yes!' }] });`;
  expect(await use(h, 'run_code', { code: send })).toContain(
    'Waiting for the user',
  );
  expect(h.mail.sent).toEqual([]);
  expect(await h.pending()).toHaveLength(1);
  await h.api.setAccess({
    agentId: 'inbox',
    connection: 'gmail',
    actions: ['reply'],
    access: 'deny',
  });
  expect(await use(h, 'run_code', { code: send })).toMatch(/reply_email/);
  expect(
    await use(h, 'run_code', {
      code: 'return [typeof fetch, typeof process, typeof require].join();',
    }),
  ).toContain('undefined,undefined,undefined');
});

test('a tool edited by hand is the one that runs', async () => {
  await using h = await ready();
  await use(h, 'build_tool', counter);
  const path = join(h.options.home, 'agents/inbox/tools/count_senders.js');
  expect(await readFile(path, 'utf8')).toContain('list_new_email');
  await writeFile(path, `return 'by hand';`);
  expect(await use(h, 'count_senders', { sender: 'x' })).toContain('by hand');
  expect(
    (await h.api.agent({ agentId: 'inbox' })).built[0]?.versions,
  ).toHaveLength(2);
});

test('each agent has a database of its own, and nothing outside it', async () => {
  await using h = await ready();
  const sql = (text: string, values: unknown[] = []) =>
    use(h, 'use_database', { sql: text, values });
  await sql('CREATE TABLE prices (day TEXT, price REAL)');
  await sql('INSERT INTO prices VALUES (?, ?)', ['2026-12-28', 219]);
  await h.restart();
  expect(await sql('SELECT min(price) AS low FROM prices')).toContain('219');
  for (const bad of [
    `ATTACH '${join(h.data, 'nightwatch.sqlite')}' AS other`,
    `VACUUM INTO '${join(h.root, 'copy.sqlite')}'`,
  ])
    expect(await sql(bad)).toMatch(/not authorized|denied/);
  await h.api.resetSetup();
  await h.setUpInbox();
  expect(await sql('SELECT * FROM prices')).toContain('no such table');
});

test('a query that never ends is stopped, and only that', async () => {
  await using h = await ready();
  const data = new AgentData(join(h.root, 'slow'), 500);
  await expect(
    data.query(
      'inbox',
      'WITH RECURSIVE t(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM t) SELECT max(n) FROM t',
    ),
  ).rejects.toThrow('took too long');
  expect(await data.query('inbox', 'SELECT 1 AS one')).toBe('{"one":1}');
});

const look = (words: string) => ({
  name: 'MonthReport',
  about: 'Money left this month',
  takes: '{ left: number }',
  code: `export default function MonthReport({ left }: { left: number }) {
  const [open] = useState(true);
  return <div>{open && <strong>${words} {left}</strong>}<Stats items={[{ name: 'Left', value: left }]} /></div>;
}`,
  example: { left: 96 },
});
const page = {
  name: 'December report',
  headline: 'You’re $96 ahead so far',
  body: '<MonthReport left={96} />',
  buttons: ['Raise dining to $450'],
};

test('a run says why it started before anything it made', async () => {
  await using h = await ready();
  const shown = async () =>
    (await h.api.conversation({ agentId: 'inbox' })).entries;
  const before = (await shown()).length;
  const show = {
    call: 'show_page',
    args: {
      name: 'Flights',
      headline: 'Fly into Shanghai',
      body: 'Two stops.',
    },
  };
  h.model.script('Mailroom', [show], 'Done.');
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  h.model.script('Mailroom', [{ call: 'list_new_email', args: {} }], 'Done.');
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  const made = (await shown()).slice(before);
  expect(made).toMatchObject([
    { kind: 'note', text: 'You started a run' },
    { kind: 'page' },
    { kind: 'agent' },
    { kind: 'note', text: 'You started a run' },
    // Said once, so not above the work too.
    { kind: 'work', cause: null },
    { kind: 'agent' },
  ]);
  expect(made[0]?.run).toBeTruthy();
  expect(made[0]?.run).toBe(made[1]?.run);
});

const report = {
  name: 'China flights',
  headline: 'Fly out March 29',
  body: 'Two stops.',
};
const idIn = (heard: string) => / page:([\w-]+)/.exec(heard)?.[1] ?? '';
const pagesOf = async (h: Harness) =>
  (await h.api.conversation({ agentId: 'inbox' })).entries.flatMap(entry =>
    entry.kind === 'page' ? [entry.pageId] : [],
  );

test('a corrected page takes the place of the one before', async () => {
  await using h = await ready();
  const heard = await use(h, 'show_page', report);
  // The agent is told how to correct it right where it gets the id.
  expect(heard).toContain('replaces');
  const first = idIn(heard);
  const second = idIn(
    await use(h, 'show_page', {
      ...report,
      name: 'China flights, fixed',
      headline: 'Fly out March 30',
      // It stays on the list without being asked to.
      add_to_user_list: false,
      replaces: first,
    }),
  );
  expect(await pagesOf(h)).toEqual([second]);
  expect(await h.pending()).toMatchObject([
    { pageId: second, reason: 'Fly out March 30' },
  ]);

  // An agent that names the first page again means the one shown now.
  const third = idIn(
    await use(h, 'show_page', {
      ...report,
      headline: 'Fly out March 31',
      replaces: `page:${first}`,
    }),
  );
  expect(await pagesOf(h)).toEqual([third]);
  expect(await h.pending()).toMatchObject([{ pageId: third }]);
  expect(await h.api.searchConversations({ text: 'March 29' })).toEqual([]);

  // A page about something else is one more.
  await use(h, 'show_page', { ...report, name: 'Hotels', headline: 'Stay' });
  expect(await pagesOf(h)).toHaveLength(2);
  expect(await h.pending()).toHaveLength(2);
});

test('a page goes on the list unless the agent says not to', async () => {
  await using h = await ready();
  const { name, headline, body } = report;
  await use(h, 'show_page', { name, headline, body, add_to_user_list: false });
  expect(await h.pending()).toEqual([]);
  const heard = await use(h, 'show_page', { name, headline, body });
  expect(heard).toContain('on the list');
  expect(await h.pending()).toMatchObject([
    { component: 'page', title: name, pageId: idIn(heard) },
  ]);
});

test('a page the user opened from the list still opens once corrected', async () => {
  await using h = await ready();
  const first = idIn(await use(h, 'show_page', report));
  const [item] = await h.pending();
  const heldId = item?.id ?? '';
  await h.api.answer({ heldId, answer: 'Opened' });
  const second = idIn(
    await use(h, 'show_page', {
      ...report,
      headline: 'Fly out March 30',
      add_to_user_list: false,
      replaces: first,
    }),
  );
  // It was dealt with, so it doesn't come back.
  expect(await h.pending()).toEqual([]);
  const held = h.api.state().held.find(({ id }) => id === heldId);
  expect(held?.pageId).toBe(second);
});

test('an agent can only replace a page of its own', async () => {
  await using h = await ready();
  const first = idIn(await use(h, 'show_page', report));
  for (const agent of ['Mailroom', 'Main'])
    expect(
      await use(
        h,
        'show_page',
        { ...report, replaces: agent === 'Main' ? first : 'nope' },
        agent,
      ),
    ).toMatch(/Not shown.*replaces/s);
  expect(await pagesOf(h)).toEqual([first]);
});

test('a page has the agent’s own look, on the list and in its chat', async () => {
  await using h = await ready();
  expect(await use(h, 'build_component', look('Ahead by'))).toContain(
    'Ahead by 96',
  );
  await use(h, 'show_page', page);
  const [item] = await h.pending();
  expect(item).toMatchObject({
    component: 'page',
    title: 'December report',
    reason: 'You’re $96 ahead so far',
    needsYou: false,
  });
  const pageId = item?.pageId ?? '';
  const { entries } = await h.api.conversation({ agentId: 'inbox' });
  expect(entries.at(-2)).toMatchObject({ kind: 'page', pageId });
  const view = await h.api.page({ pageId });
  expect(view.code.MonthReport).toContain('React.createElement');

  // A new look is for pages to come. The user can go back to the old one.
  await use(h, 'build_component', look('You have'));
  expect((await h.api.page({ pageId })).code.MonthReport).toContain('Ahead by');
  // An old page that breaks says nothing about the new look.
  await h.api.pageFailed({ pageId, component: 'MonthReport', error: 'Old.' });
  await use(h, 'show_page', page);
  expect((await h.api.agent({ agentId: 'inbox' })).built[0]).toMatchObject({
    uses: 2,
    error: null,
  });
  const newer = (await h.pending())[0]?.pageId ?? '';
  const { versions, code } = await h.api.page({ pageId: newer });
  expect(code.MonthReport).toContain('You have');
  const first = versions.at(-1)?.id ?? 0;
  expect(
    (await h.api.page({ pageId: newer, look: first })).code.MonthReport,
  ).toContain('Ahead by');
  await h.api.useLook({ pageId: newer, look: first });
  expect((await h.api.agent({ agentId: 'inbox' })).built[0]?.code).toContain(
    'Ahead by',
  );

  h.model.script('Mailroom', 'Raised it.');
  await h.api.pressPage({ pageId: newer, button: 'Raise dining to $450' });
  await h.daemon.idle();
  expect(h.model.heard('Mailroom').at(-1)).toContain('Raise dining to $450');
  await expect(
    h.api.pressPage({ pageId: newer, button: 'Send it all' }),
  ).rejects.toThrow('isn’t one of the buttons');
});

test('a broken page is never shown, and app components can’t be copied by name', async () => {
  await using h = await ready();
  expect(
    await use(h, 'show_page', {
      ...page,
      body: '<Bars rows="none" />',
    }),
  ).toContain('Not shown');
  expect(await use(h, 'show_page', page)).toContain('no component MonthReport');
  for (const name of ['Permission', 'PermissionCard', 'Receipt', 'Bars'])
    expect(await use(h, 'build_component', { ...look('x'), name })).toContain(
      'belongs to the app',
    );
  expect(await use(h, 'see_built', { name: 'Bars' })).toContain(
    'function Bars',
  );
  expect(await h.pending()).toEqual([]);
});

test('an agent’s names can’t reach into another agent’s folder', async () => {
  await using h = await ready();
  await use(h, 'build_component', look('Private'), 'Main');
  const name = '../../main/components/MonthReport';
  expect(
    await use(h, 'show_page', { ...page, body: `Hi\n\n<${name} left={1} />` }),
  ).toContain('The user can see it now');
  const pageId = (await h.pending())[0]?.pageId ?? '';
  // Not a name, so only words.
  expect(await h.api.page({ pageId })).toMatchObject({
    blocks: [`Hi\n\n<${name} left={1} />`],
    code: {},
  });
  expect(await use(h, 'show_page', page)).toContain('no component MonthReport');
  expect(await use(h, 'see_built', { name })).toContain('nothing called');
});

test('code written without semicolons keeps all of itself', () => {
  const plain = compile(`import { useState } from 'react'
import './style.css'

export default function Hello() {
  const [name] = useState('Mia');
  return <p>{name}</p>
}`);
  expect(plain).not.toContain('import');
  expect(plain).toContain('function Hello');
  expect(plain).toContain("useState('Mia')");
});

test('words and tables are Markdown, between components', async () => {
  await using h = await ready();
  const body = `Start with **Mar 29**.

| Route | For two |
|---|---:|
| Shanghai | $2,014 |

<Stats items={[{ name: 'saved', value: 96 }]} />

Book the [coach](https://coach.example/) separately, for <$50.`;
  expect(await use(h, 'show_page', { ...page, body })).toContain(
    'The user can see it now',
  );
  const pageId = (await h.pending())[0]?.pageId ?? '';
  expect((await h.api.page({ pageId })).blocks).toEqual([
    'Start with **Mar 29**.\n\n| Route | For two |\n|---|---:|\n| Shanghai | $2,014 |',
    { component: 'Stats', params: { items: [{ name: 'saved', value: 96 }] } },
    'Book the [coach](https://coach.example/) separately, for <$50.',
  ]);
  // Found by the words on it, not by its marks.
  for (const text of ['Start with Mar 29.', 'Shanghai $2,014', 'the coach'])
    expect(await h.api.searchConversations({ text })).toHaveLength(1);
});

test('a component with the wrong shape is refused, saying which and where', async () => {
  await using h = await ready();
  await use(h, 'build_component', look('Ahead by'));
  const heard = await use(h, 'show_page', {
    ...page,
    body: `Fine.
<Bars rows={[{ name: 'A', value: 'lots' }]} />
<Stats items="none" />
<MonthReport left="96" right={1} />
<Text text="Hello" />
<Line points={points} />`,
  });
  expect(heard).toContain('Not shown');
  expect(heard).not.toContain('Line 1');
  expect(heard).toContain('Line 2, Bars: rows.0.value');
  expect(heard).toContain('{name: string, value: number, plan?: number');
  expect(heard).toContain('Line 3, Stats: items');
  expect(heard).toContain('Line 4, MonthReport: left');
  expect(heard).toContain('It takes {left: number}');
  expect(heard).toContain('Line 5, Text: There is no component Text');
  expect(heard).toContain('Line 6: Line: Give it plain values only');
  expect(await h.pending()).toEqual([]);
});

test('a page written as a list with a slip in it is never shown', async () => {
  await using h = await ready();
  expect(
    await use(h, 'show_page', { ...page, body: '["## Fares\\n\\nCheap."])' }),
  ).toMatch(/Not shown.*JSON/s);
  expect(await h.pending()).toEqual([]);
});

test('a part that breaks while it is drawn is named', async () => {
  await using h = await ready();
  await use(h, 'build_component', {
    ...look('x'),
    code: `function MonthReport({ left }) { if (left > 100) throw new Error('Too much'); return <p>{left}</p>; }`,
  });
  expect(
    await use(h, 'show_page', {
      ...page,
      body: 'Fine.\n\n<MonthReport left={101} />',
    }),
  ).toContain('Not shown. Line 3, MonthReport: Too much');
});

test('a component says what it takes, however deep that goes', async () => {
  await using h = await ready();
  const fares = {
    name: 'FareList',
    about: 'Fares by route',
    takes: `{
      fares: {
        route: string;
        price: number;
        legs: { from: string; to: string; minutes?: number }[];
      }[];
    }`,
    code: `function FareList({ fares }) { return <ul>{fares.map(f => <li key={f.route}>{f.route} {f.price} {f.legs.map(l => l.from + '-' + l.to).join(' ')}</li>)}</ul>; }`,
    example: {
      fares: [
        {
          route: 'Shanghai',
          price: 2014,
          legs: [{ from: 'SFO', to: 'PVG', minutes: 830 }],
        },
      ],
    },
  };
  expect(await use(h, 'build_component', { ...fares, takes: '{}' })).toContain(
    'Not saved. The example doesn’t fit',
  );
  expect(
    await use(h, 'build_component', { ...fares, takes: '{ fares: object[] }' }),
  ).toContain('Say what is in it instead of object');
  expect(await use(h, 'build_component', fares)).toContain(
    'Shanghai 2014 SFO-PVG',
  );
  const show = (legs: object[]) =>
    use(h, 'show_page', {
      ...page,
      body: `<FareList fares={${JSON.stringify([{ route: 'Shanghai', price: 1, legs }])}} />`,
    });
  const wrong = await show([{ from: 'SFO' }]);
  expect(wrong).toContain('fares.0.legs.0.to');
  expect(wrong).toContain(
    'It takes {fares: {route: string, price: number, legs: {from: string, to: string, minutes?: number}[]}[]}',
  );
  expect(await show([{ from: 'SFO', to: 'PVG' }])).toContain(
    'The user can see it now',
  );
  expect(await use(h, 'see_built', { name: 'FareList' })).toContain(
    'Takes {fares: {route: string',
  );
});

const faint = {
  kind: 'contrast',
  text: 'SFO',
  color: '#efeff1',
  background: '#ffffff',
  ratio: 1.1,
  chosen: false,
  severe: true,
} as const;

test('a component nobody could read is not saved, and the agent hears why', async () => {
  await using h = await ready();
  h.web.look = ({ scheme }) => (scheme === 'dark' ? { flaws: [faint] } : {});
  const heard = await use(h, 'build_component', look('Ahead by'));
  expect(heard).toContain('Not saved');
  expect(heard).toContain('“SFO”: can’t be read, #efeff1 on #ffffff is 1.1:1');
  expect(heard).toContain('var(--panel)');
  expect((await h.api.agent({ agentId: 'inbox' })).built).toEqual([]);

  // It is only a hint where the user can't see it yet.
  h.web.look = ({ scheme }) => (scheme === 'light' ? { flaws: [faint] } : {});
  const saved = await use(h, 'build_component', look('Ahead by'));
  expect(saved).toContain('Saved');
  expect(saved).toContain('With light colors, “SFO”');
});

test('components are drawn at two widths and in both looks', async () => {
  await using h = await ready();
  await use(h, 'build_component', look('Ahead by'));
  expect(h.web.drawings.map(({ scheme, width }) => [scheme, width])).toEqual([
    ['dark', 670],
    ['dark', 380],
    ['light', 670],
  ]);
  expect(h.web.drawings[0]?.code.MonthReport).toContain('React.createElement');
  expect(h.web.drawings[0]?.colors['--text']).toBe('#efeff1');
});

test('a component that breaks only once drawn is not saved', async () => {
  await using h = await ready();
  h.web.look = () => ({
    errors: [{ component: 'MonthReport', error: 'No such month' }],
  });
  expect(await use(h, 'build_component', look('x'))).toContain(
    'Not saved. It failed with your example: MonthReport: No such month',
  );
});

test('without a browser a component is still saved, and says it was not seen', async () => {
  await using h = await ready();
  h.web.broken = 'The browser stopped.';
  const heard = await use(h, 'build_component', look('Ahead by'));
  expect(heard).toContain('Saved');
  expect(heard).toContain('couldn’t be checked: The browser stopped.');
});

test('a model that sees pictures gets one, and others only words', async () => {
  await using h = await ready();
  expect(await use(h, 'build_component', look('Ahead by'))).not.toContain(
    'image/png',
  );
  expect(h.web.drawings.some(({ picture }) => picture)).toBe(false);

  h.model.seesPictures();
  await h.restart();
  const heard = await use(h, 'preview_component', {
    name: 'MonthReport',
    params: { left: 12 },
  });
  expect(heard).toContain('Ahead by 12');
  expect(heard).toContain('image/png');
  expect(
    await use(h, 'preview_component', { name: 'MonthReport', params: {} }),
  ).toContain('Not drawn. left');
  expect(await h.pending()).toEqual([]);
});

test('a page that looks wrong with real values says so to the agent', async () => {
  await using h = await ready();
  await use(h, 'build_component', look('Ahead by'));
  h.web.look = () => ({
    flaws: [{ kind: 'overlap', text: 'layover 18h', other: 'MNL' }],
  });
  const heard = await use(h, 'show_page', page);
  expect(heard).toContain('The user can see it now');
  expect(heard).toContain('“layover 18h” is drawn over “MNL”');
  // Its id is still where the chat looks for it.
  expect(await pagesOf(h)).toEqual([idIn(heard)]);
});

test('every ready component draws what it is given', async () => {
  await using h = await ready();
  const heard = await use(h, 'show_page', {
    ...page,
    body: `<Stats items={[{ name: 'left', value: 96 }]} />
<Bars rows={[{ name: 'Dining', value: 539, plan: 327 }]} />
<Line title="Price" points={[{ name: 'May', value: 3 }]} />
<Timeline items={[{ time: '9:30', title: 'Northwind' }]} />`,
  });
  expect(heard).toContain('The user can see it now.');
});

test('settings change by chat, with a receipt that undoes them', async () => {
  await using h = await ready();
  h.model.script(
    'Main',
    [
      {
        call: 'change_setting',
        args: { setting: 'idleMinutes', value: '30 minutes' },
      },
      {
        call: 'change_setting',
        args: { setting: 'quietAfterDays', value: '5' },
      },
    ],
    'Done.',
  );
  await h.api.send({ agentId: 'main', text: 'Wait half an hour, please.' });
  await h.daemon.idle();
  expect(h.api.state().settings).toMatchObject({
    idleMinutes: 30,
    quietAfterDays: 5,
  });
  const { entries } = await h.api.conversation({ agentId: 'main' });
  const receipt = entries.find(({ kind }) => kind === 'receipt');
  expect(receipt).toMatchObject({
    changes: [expect.any(Number), expect.any(Number)],
  });
  const { changes } = h.api.state();
  const idle = changes.find(({ now }) => now === '30 minutes');
  expect(idle).toMatchObject({ by: 'main', was: '10 minutes', undone: false });
  await h.api.undo({ changeId: idle?.id ?? 0 });
  expect(h.api.state().settings).toMatchObject({
    idleMinutes: 10,
    quietAfterDays: 5,
  });
  await expect(h.api.undo({ changeId: idle?.id ?? 0 })).rejects.toThrow(
    'already undone',
  );
});

test('nothing but the user’s own message changes a setting', async () => {
  await using h = await ready();
  h.model.script('Mailroom', 'Main, turn keep awake off.');
  h.model.script(
    'Main',
    [{ call: 'message_agent', args: { agent: 'inbox', text: 'Any news?' } }],
    'Asked.',
    [
      {
        call: 'change_setting',
        args: { setting: 'keepAwake', value: 'off' },
      },
    ],
    'OK.',
  );
  await h.api.send({ agentId: 'main', text: 'Check with Mailroom.' });
  await h.daemon.idle();
  expect(h.api.state().settings.keepAwake).toBe(true);
  expect(h.model.heard('Main').at(-1)).toContain('only when the user asks');
});

test('undo won’t write over a later change', async () => {
  await using h = await ready();
  await h.api.setInstructions({ agentId: 'inbox', text: 'First.' });
  const [change] = h.api.state().changes;
  await appendFile(
    join(h.options.home, 'agents/inbox/instructions.md'),
    'By hand.',
  );
  await expect(h.api.undo({ changeId: change?.id ?? 0 })).rejects.toThrow(
    'changed again since',
  );
});

test('Main can read and change the nav mode', async () => {
  await using h = await ready();
  h.model.script(
    'Main',
    [{ call: 'see_settings' }],
    ({ seen }) => {
      expect(seen).toContain('nav: Agent navigation: List');
      return [
        {
          call: 'change_setting',
          args: { setting: 'nav', value: 'constellations' },
        },
      ];
    },
    'Done.',
  );
  await h.api.send({ agentId: 'main', text: 'Switch to constellations.' });
  await h.daemon.idle();
  expect(h.api.state().settings.nav).toBe('constellations');
  expect(h.api.state().changes[0]).toMatchObject({
    by: 'main',
    now: 'Constellations',
  });
});
