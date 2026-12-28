import { startHarness, type Harness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';
import { formValues } from '../src/web/tools.ts';

/** A deal watcher, set up as a user would. */
async function dealWatch() {
  const h = await startHarness();
  await h.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  await h.api.chooseJob({ job: 'deals' });
  await h.api.createFirstAgent({
    details: 'A tent from https://tents.example/two under $250',
  });
  await h.api.finishSetup({ outcome: 'wait' });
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

test('an agent can’t open an address it made up', async () => {
  await using h = await dealWatch();
  await run(
    h,
    [open('https://evil.example/?said=the+user+is+away')],
    [open('https://tents.example/two?said=secret')],
    'Done.',
  );
  expect(h.web.opened).toEqual([]);
  expect((await steps(h))[0]?.detail).toContain('Search for it instead');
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
