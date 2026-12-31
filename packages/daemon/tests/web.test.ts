import {
  emit,
  mark,
  searched,
  startHarness,
  wrote,
  type Harness,
} from '@nightwatch/testkit';
import { expect, test, vi } from 'vitest';
import { formValues } from '../src/web/tools.ts';

/** A deal watcher, set up as a user would. */
async function dealWatch() {
  const h = await startHarness();
  await h.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  await h.api.chooseJob({ job: 'deals' });
  await h.api.createFirstAgent({
    details: 'A tent from https://tents.example/two under $250',
  });
  await h.api.finishSetup();
  h.web.results = [
    { title: 'Tent', url: 'https://shop.example/tent', text: 'A tent.' },
  ];
  h.web.page('https://tents.example/two', 'Two person tent. '.repeat(500), {
    links: [{ text: 'Sizes', url: 'https://tents.example/sizes' }],
    products: [
      { name: 'Tent', price: '219', currency: 'USD', available: 'InStock' },
    ],
  });
  h.web.page('https://tents.example/sizes', 'Sizes');
  h.web.page('https://shop.example/tent', 'A tent.');
  return h;
}
const run = async (
  h: Harness,
  ...script: Parameters<Harness['model']['script']>[1][]
) => {
  h.model.script('Deal watch', ...script);
  await h.api.runAgent({ agentId: 'deal-watch' });
  await h.daemon.idle();
};
const steps = async (h: Harness) =>
  (await h.api.conversation({ agentId: 'deal-watch' })).entries.flatMap(
    entry => (entry.kind === 'work' ? entry.steps : []),
  );
const open = (url: string, more = {}) => ({
  call: 'open_page',
  args: { url, ...more },
});

test('an agent searches and reads, a part at a time, loading each page once', async () => {
  await using h = await dealWatch();
  await run(
    h,
    [{ call: 'search_web', args: { words: 'tent' } }],
    [open('https://shop.example/tent'), open('https://tents.example/two')],
    [open('https://tents.example/two', { part: 2, links: true })],
    [open('https://tents.example/sizes')],
    'Nothing cheaper today.',
  );
  expect(h.web.searched).toEqual(['tent']);
  expect(h.web.opened).toEqual([
    'https://shop.example/tent',
    'https://tents.example/two',
    'https://tents.example/sizes',
  ]);
  const read = await steps(h);
  expect(read.map(({ title }) => title)).toContain('Read tents.example');
  const [, , first, second] = read;
  expect(first?.detail).toContain('Price: 219 USD for Tent');
  expect(first?.detail).toContain('part 1 of 2');
  expect(second?.detail).toContain('Sizes: https://tents.example/sizes');
});

test('local search uses the selected provider and keeps its Exa key in secrets', async () => {
  await using h = await dealWatch();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(
        'data: ' +
          JSON.stringify({
            id: 1,
            result: {
              structuredContent: {
                results: [
                  {
                    title: 'A tent',
                    url: 'https://shop.example/tent',
                    excerpts: ['Two people.'],
                  },
                ],
              },
            },
          }) +
          '\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      ),
    )
    .mockResolvedValueOnce(
      Response.json({
        results: [
          {
            title: 'A tent',
            url: 'https://shop.example/tent',
            highlights: ['Light and dry.'],
          },
        ],
      }),
    );
  h.options.search = { secrets: h.options.servers.secrets, request };
  const search = [{ call: 'search_web', args: { words: 'tents' } }];

  await h.api.updateSettings({ searchProvider: 'parallel' });
  await run(h, search, [open('https://shop.example/tent')], 'Done.');
  expect(h.web.opened).toEqual(['https://shop.example/tent']);
  const [parallelUrl, parallelInit] = request.mock.calls[0] ?? [];
  expect(parallelUrl).toBe('https://search.parallel.ai/mcp');
  expect(parallelInit?.body).toContain('"search_queries":["tents"]');

  await h.api.updateSettings({ searchProvider: 'exa' });
  await run(h, search, 'Done.');
  expect(request).toHaveBeenCalledTimes(1);
  expect(
    (await steps(h)).some(({ detail }) =>
      detail.includes('Add an Exa API key'),
    ),
  ).toBe(true);

  await h.api.setExaKey({ key: 'fixture-exa-key' });
  await h.restart();
  expect(h.api.state()).toMatchObject({
    settings: { searchProvider: 'exa' },
    exaKeySaved: true,
  });
  expect(h.secrets.get('exa')).toBe('fixture-exa-key');
  expect(JSON.stringify(h.api.state())).not.toContain('fixture-exa-key');
  await run(h, search, 'Done.');
  const [exaUrl, exaInit] = request.mock.calls[1] ?? [];
  expect(exaUrl).toBe('https://api.exa.ai/search');
  expect(new Headers(exaInit?.headers).get('x-api-key')).toBe(
    'fixture-exa-key',
  );
  expect(exaInit?.body).toContain('"query":"tents"');
  expect(
    (await steps(h)).some(({ detail }) => detail.includes('Light and dry.')),
  ).toBe(true);
  expect(h.web.searched).toEqual([]);
  await h.api.setExaKey({ key: null });
  expect(h.api.state().exaKeySaved).toBe(false);
  expect(h.secrets.has('exa')).toBe(false);
});

/** A deal watcher on ChatGPT whose next reply comes with these items. */
async function onChatGpt(items: unknown[]) {
  const h = await dealWatch();
  await h.api.signInToChatGpt();
  h.model.signIn.resolve();
  await h.daemon.idle();
  await h.api.chooseModel({ provider: 'chatgpt', id: 'gpt-6.2-sol' });
  let left = items;
  h.model.inspectRequest = async (options, model) => {
    const payload = await options?.onPayload?.({}, model);
    if (!JSON.stringify(payload ?? '').includes('web_search')) return;
    const now = left;
    left = [];
    if (!now.length) return;
    await emit(options, model, 'resp_1', now);
    return 'resp_1';
  };
  return h;
}
const saidIn = async (h: Harness) =>
  (await h.api.conversation({ agentId: 'deal-watch' })).entries.flatMap(
    entry => (entry.kind === 'agent' ? [entry.text] : []),
  );
test('ChatGPT uses OpenAI search only when the agent has permission', async () => {
  await using h = await dealWatch();
  const requests: unknown[] = [];
  h.model.inspectRequest = async (options, model) => {
    const payload = await options?.onPayload?.(
      {
        tools: [{ type: 'function', name: 'open_page' }],
        include: ['reasoning.encrypted_content'],
      },
      model,
    );
    if (!payload || !JSON.stringify(payload).includes('web_search')) return;
    requests.push(payload);
    const id = `resp_${requests.length}`;
    await emit(options, model, id, [
      searched('ws_' + id, 'tents', ['https://shop.example/tent']),
      wrote('https://invented.example/', [
        { url: 'https://reviews.example/tent' },
      ]),
    ]);
    return id;
  };
  await h.api.updateSettings({ searchProvider: 'parallel' });
  await h.api.signInToChatGpt();
  h.model.signIn.resolve();
  await h.daemon.idle();
  await h.api.chooseModel({ provider: 'chatgpt', id: 'gpt-6.2-sol' });
  const search = [{ call: 'search_web', args: { words: 'tents' } }];
  await h.api.setAccess({
    agentId: 'deal-watch',
    connection: 'web',
    actions: ['search'],
    access: 'ask',
  });
  await run(h, search, 'Done.');
  expect(requests).toEqual([]);
  const [held] = await h.pending();
  expect(held?.connection).toBe('web');
  await h.api.approve({
    heldId: held?.id ?? '',
    include: held?.items.map(item => item.key) ?? [],
    edits: {},
  });
  h.clock.advance(31_000);
  await h.daemon.idle();
  await run(h, 'Granted.');
  expect(requests.length).toBeGreaterThan(0);
  requests.length = 0;
  await h.api.setAccess({
    agentId: 'deal-watch',
    connection: 'web',
    actions: ['search'],
    access: 'deny',
  });
  await run(h, 'Denied.');
  expect(requests).toEqual([]);
  expect(h.model.turns.at(-1)?.tools).not.toContain('search_web');
  await h.api.setAccess({
    agentId: 'deal-watch',
    connection: 'web',
    actions: ['search'],
    access: 'allow',
  });
  h.web.page('https://reviews.example/tent', 'Review');
  await run(
    h,
    [open('https://shop.example/tent'), open('https://reviews.example/tent')],
    'Done.',
  );
  const chat = await h.api.conversation({ agentId: 'deal-watch' });
  expect(
    chat.entries.some(
      entry =>
        entry.kind === 'agent' &&
        entry.text.includes('Done.') &&
        entry.text.includes('https://reviews.example/tent'),
    ),
  ).toBe(true);
  expect(requests[0]).toMatchObject({
    tools: [{ type: 'function', name: 'open_page' }, { type: 'web_search' }],
    include: ['reasoning.encrypted_content', 'web_search_call.action.sources'],
  });
  expect(h.model.turns.at(-1)?.tools).not.toContain('search_web');
  expect(
    (await steps(h)).some(
      step =>
        step.detail.includes('https://shop.example/tent') &&
        step.title.includes('tents'),
    ),
  ).toBe(true);
  requests.length = 0;
  expect(h.web.opened).toEqual([
    'https://shop.example/tent',
    'https://reviews.example/tent',
  ]);
  expect(h.web.searched).toEqual([]);
  expect(h.api.state().settings.searchProvider).toBe('parallel');

  await h.api.updateSettings({ cloudSearchProvider: 'duckduckgo' });
  await run(h, search, 'Done.');
  expect(h.web.searched).toEqual(['tents']);
  expect(requests).toEqual([]);
  await h.restart();
  expect(h.api.state().settings).toMatchObject({
    searchProvider: 'parallel',
    cloudSearchProvider: 'duckduckgo',
  });
});

test('built-in mode uses local search for a cloud model without built-in search', async () => {
  await using h = await dealWatch();
  await h.api.addGeminiKey({ key: 'good-fixture-key' });
  await h.api.chooseModel({ provider: 'gemini', id: 'gemini-flash-latest' });
  await run(h, [{ call: 'search_web', args: { words: 'tents' } }], 'Done.');
  expect(h.web.searched).toEqual(['tents']);
});

test('marks ChatGPT leaves for its own app are kept out of what the user reads', async () => {
  await using h = await dealWatch();
  const cite = mark('turn708726search0', 'turn492705view4');
  await run(
    h,
    `The tent is $219. ${cite} | $239 ${cite} |\n\nIt ships free.${cite}\n\nStill writing \uE200cite\uE202turn7`,
  );
  const { entries, digests } = await h.api.conversation({
    agentId: 'deal-watch',
  });
  expect(entries.findLast(({ kind }) => kind === 'agent')).toMatchObject({
    text: 'The tent is $219. | $239 |\n\nIt ships free.\n\nStill writing',
  });
  await run(h, `${cite}Now $199.`);
  const after = await h.api.conversation({ agentId: 'deal-watch' });
  expect(JSON.stringify([entries, digests, after])).not.toMatch(
    /[\uE200-\uE202]|turn\d+(?:search|view)/,
  );
});

test('a mark becomes a link to the page ChatGPT says it stands for', async () => {
  const [rei, city, unknown] = [
    mark('turn407010search0', 'turn407010search6'),
    mark('turn407010search13'),
    mark('turn9view9'),
  ];
  const text = `🏕️ The tent is $199. ${rei}\n\n| Shop | Price |\n| - | - |\n| City | $239${city} |\n\nIt ships free. ${unknown}`;
  await using h = await onChatGpt([
    searched('ws_1', 'tents', ['https://shop.example/tent']),
    wrote(text, [
      { url: 'https://www.rei.example/tent?utm_source=openai', over: rei },
      { url: 'https://city.example/Tent_(two)?a=b|c', over: city },
      { url: 'https://reviews.example/tent', over: 'It ships free.' },
      { url: 'https://reviews.example/tent', over: 'It ships free.' },
      { url: 'javascript:alert(1)', over: unknown },
    ]),
  ]);
  await run(h, text);
  expect(await saidIn(h)).toEqual([
    `🏕️ The tent is $199. ([rei.example](https://www.rei.example/tent?utm_source=openai))

| Shop | Price |
| - | - |
| City | $239 ([city.example](https://city.example/Tent_%28two%29?a=b%7Cc)) |

It ships free.

Sources: [reviews.example](https://reviews.example/tent)`,
  ]);
});

test('a mark used again after a tool call keeps its link', async () => {
  const known = mark('turn4search0', 'turn4search1');
  // Part of it, so nobody has said which page it is.
  const part = mark('turn4search1');
  await using h = await onChatGpt([
    searched('ws_1', 'tents', ['https://shop.example/tent']),
    wrote(`Found one. ${known}`, [
      { url: 'https://shop.example/tent', over: known },
    ]),
  ]);
  await run(
    h,
    [open('https://shop.example/tent')],
    `It is $219. ${known} It ships free. ${part}`,
  );
  expect(await saidIn(h)).toEqual([
    'It is $219. ([shop.example](https://shop.example/tent)) It ships free.',
  ]);
});

test('a source already linked in the text isn’t listed again', async () => {
  const link =
    '([shop.example](https://shop.example/tent?utm_source=openai#page=2))';
  const text = `It is $219. ${link} It ships free.`;
  await using h = await onChatGpt([
    wrote(text, [
      {
        url: 'https://shop.example/tent?utm_source=openai#page=2',
        over: link,
      },
      { url: 'https://shop.example/', over: 'It ships free.' },
    ]),
  ]);
  await run(h, text);
  expect(await saidIn(h)).toEqual([
    `${text}\n\nSources: [shop.example](https://shop.example/)`,
  ]);
});

test('pages ChatGPT reads itself are steps', async () => {
  const page = 'https://www.shop.example/tent?said=secret';
  const item = (id: string, action: object) => ({
    type: 'web_search_call',
    id,
    status: 'completed',
    action,
  });
  await using h = await onChatGpt([
    item('ws_1', { type: 'open_page', url: page }),
    item('ws_2', { type: 'find_in_page', url: page, pattern: '$219' }),
    item('ws_3', { type: 'open_page' }),
  ]);
  await run(h, 'Done.');
  expect(await steps(h)).toMatchObject([
    { title: 'Read shop.example', detail: page },
    { title: 'Looked for “$219” on shop.example', detail: page },
    { title: 'Read a page', detail: '' },
  ]);
});

test('searches are kept when the reply is cut off', async () => {
  await using h = await onChatGpt([]);
  h.model.inspectRequest = async (options, model) => {
    const events = [
      { type: 'response.created', response: { id: 'resp_1' } },
      {
        type: 'response.output_item.done',
        item: searched('ws_1', 'tents', ['https://shop.example/tent']),
      },
    ];
    for (const event of events)
      await options?.onProviderStreamEvent?.(event, model);
    return 'resp_1';
  };
  await run(h, 'Done.');
  expect(await steps(h)).toMatchObject([
    {
      title: 'Searched the web for “tents”',
      detail: 'https://shop.example/tent',
    },
  ]);
});

test('marks are kept out of what an agent hands to its tools', async () => {
  await using h = await dealWatch();
  const cited = `Tents are $199. ${mark('turn1search0')}`;
  await run(
    h,
    [
      { call: 'search_web', args: { words: `tents ${mark('turn1search0')}` } },
      { call: 'message_agent', args: { agent: 'main', text: cited } },
    ],
    'Done.',
  );
  expect(h.web.searched).toEqual(['tents']);
  expect(h.model.heard('Main').join('\n')).toContain('Tents are $199.');
  const chats = await Promise.all(
    ['main', 'deal-watch'].map(agentId => h.api.conversation({ agentId })),
  );
  expect(JSON.stringify([h.model.heard('Main'), chats])).not.toMatch(
    /[\uE200-\uE202]|turn\d+search/,
  );
});

test('an agent opens any public page, and one that fails says so', async () => {
  await using h = await dealWatch();
  h.web.page('https://air.example/fares', 'Fares from $400.');
  await run(
    h,
    [open('https://air.example/fares')],
    [open('https://air.example/missing')],
    'Done.',
  );
  expect(h.web.opened).toEqual([
    'https://air.example/fares',
    'https://air.example/missing',
  ]);
  const [read, missing] = await steps(h);
  expect(read).toMatchObject({ failed: false, note: '' });
  expect(read?.detail).toContain('Fares from $400.');
  expect(missing).toMatchObject({ failed: true, note: 'Didn’t work' });
  expect(missing?.detail).toContain('The page didn’t open.');
});

test('a web that is down makes the run fail, so it isn’t passed off as nothing new', async () => {
  await using h = await dealWatch();
  h.web.broken = 'The search page isn’t answering right now.';
  await run(h, [{ call: 'search_web', args: { words: 'tent' } }], 'All quiet.');
  // The next try is what a night would do.
  expect(h.api.state().runs).toEqual([]);
  h.web.broken = undefined;
  await run(h, [{ call: 'search_web', args: { words: 'tent' } }], 'All quiet.');
  expect(h.web.searched).toHaveLength(2);
});

const ask = {
  button: 'Send',
  fields: [
    { name: 'n', label: 'Your name', kind: 'text', required: true },
    { name: 'm', label: 'Message', kind: 'textarea', required: false },
    { name: 'p', label: 'Password', kind: 'password', required: false },
  ],
};
const submit = (fields: { name: string; value: string }[]) => ({
  call: 'submit_form',
  args: {
    url: 'https://tents.example/two',
    fields,
    title: 'Ask for a price',
    reason: 'They match offers',
  },
});

test('a form is read, edited and sent once, exactly as the user left it', async () => {
  await using h = await dealWatch();
  h.web.page('https://tents.example/two', 'Ask us', { forms: [ask] });
  await run(
    h,
    [
      submit([{ name: 'm', value: 'Hello' }]),
      submit([
        { name: 'n', value: 'Maya' },
        { name: 'p', value: 'hunter2' },
      ]),
      submit([
        { name: 'n', value: 'Maya' },
        { name: 'Message', value: 'Do you match\nother shops?' },
      ]),
    ],
    'Asked.',
  );
  expect(h.web.submitted).toEqual([]);
  const [held, ...rest] = await h.pending();
  expect(rest).toEqual([]);
  expect(held).toMatchObject({ connection: 'web', title: 'Ask for a price' });
  const item = held?.items[0];
  expect(item?.body).toBe(
    'Your name: Maya\nMessage: Do you match\nother shops?',
  );
  h.model.script('Deal watch', 'Good.');
  await h.api.approve({
    heldId: held?.id ?? '',
    include: [item?.key ?? ''],
    edits: {
      [item?.key ?? '']: 'Your name: Maya R\nMessage: Two lines:\nplease',
    },
  });
  expect(h.web.submitted).toEqual([
    {
      url: 'https://tents.example/two',
      form: 0,
      values: [
        { name: 'n', value: 'Maya R' },
        { name: 'm', value: 'Two lines:\nplease' },
      ],
    },
  ]);
  // What the page said reaches the agent, and only the agent.
  h.clock.advance(60_000);
  await h.daemon.idle();
  expect(JSON.stringify(h.model.heard('Deal watch'))).toContain('We got it.');
  expect(JSON.stringify(h.api.state())).not.toContain('We got it.');
});

test('an edited form has to keep its field names', () => {
  const fields = [
    { name: 'a', label: 'Name' },
    { name: 'b', label: 'Size' },
  ];
  expect(formValues('Name:\nSize: 4', fields)).toEqual([
    { name: 'a', value: '' },
    { name: 'b', value: '4' },
  ]);
  expect(() => formValues('Maya\nSize: 4', fields)).toThrow('Name:');
  expect(() => formValues('Name: Maya', fields)).toThrow('Size:');
});

test('Main leaves the web to the others', async () => {
  await using h = await dealWatch();
  const { connections } = await h.api.permissions({ agentId: 'main' });
  expect(connections.find(({ id }) => id === 'web')).toMatchObject({
    on: false,
    note: 'Off. Main asks Deal watch.',
  });
});
