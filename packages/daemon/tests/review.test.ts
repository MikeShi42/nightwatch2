import { startHarness, type Harness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';

const DAY = 24 * 60 * 60_000;

async function ready() {
  const h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  await h.daemon.idle();
  return h;
}
type Script = Parameters<Harness['model']['script']>[1];
const run = async (h: Harness, agent: string, ...script: Script[]) => {
  h.model.script(agent, ...script);
  await h.api.send({
    agentId: agent === 'Mailroom' ? 'inbox' : agent.toLowerCase(),
    text: 'Go on',
  });
  return h.pending();
};
type Calls = Exclude<Extract<Script, readonly unknown[]>, string>;
const tell = (args: Record<string, unknown> = {}): Calls => [
  {
    call: 'tell_user',
    args: {
      title: 'Electric bill is due Friday',
      reason: '$84',
      topic: 'electric-bill',
      facts: [{ name: 'Amount', value: '$84' }],
      ...args,
    },
  },
];
const ask = (args: Record<string, unknown> = {}): Calls => [
  {
    call: 'ask_user',
    args: {
      title: 'Pick a water heater quote',
      reason: 'Same unit, $640 apart',
      topic: 'water-heater',
      answers: [
        { name: 'Bayline Plumbing', detail: 'Wednesday', value: '$2,890' },
        { name: 'Ortega and Sons', value: '$2,250' },
      ],
      button: 'Accept by email',
      other_button: 'Ask for a better price',
      ...args,
    },
  },
];
const seen = (h: Harness) => h.model.turns.at(-1)?.seen ?? '';
/** Lets the agent hear what the user decided. */
const settle = async (h: Harness) => {
  await h.daemon.idle();
  h.clock.advance(31_000);
  await h.daemon.idle();
};
/** A day in which the Mac was on for a while. */
async function dayPasses(h: Harness) {
  const next = h.clock.now() + DAY;
  for (let n = 0; n < 31; n += 1) {
    h.clock.advance(60_000);
    await h.daemon.idle();
  }
  h.clock.sleepUntil(next);
}

test('a question and a fact on one topic never replace each other', async () => {
  await using h = await ready();
  const topic = 'briefing';
  await run(h, 'Mailroom', ask({ topic, title: 'Join it?' }), 'OK.');
  await run(h, 'Mailroom', tell({ topic, title: 'Tuesday' }), 'OK.');
  expect(seen(h)).toContain('Not added: it would replace “Join it?”');
  await run(h, 'Mailroom', tell({ topic: 'day', title: 'Tuesday' }), 'OK.');
  const items = await run(h, 'Mailroom', ask({ topic: 'day' }), 'OK.');
  expect(seen(h)).toContain('Not added: it would replace “Tuesday”');
  expect(items.map(({ title }) => title).toSorted()).toEqual([
    'Join it?',
    'Tuesday',
  ]);
});

test('a newer item on a topic takes the place of the old one', async () => {
  await using h = await ready();
  await run(h, 'Mailroom', tell(), 'OK.');
  const items = await run(h, 'Mailroom', tell({ reason: 'Now $91' }), 'OK.');
  expect(items).toMatchObject([
    {
      component: 'update',
      needsYou: false,
      title: 'Electric bill is due Friday',
      reason: 'Now $91',
    },
  ]);
});

test('what the user has dealt with doesn’t come back unchanged', async () => {
  await using h = await ready();
  const [item] = await run(h, 'Mailroom', tell(), 'OK.');
  const turns = h.model.turns.length;
  await h.api.decline({ heldId: item?.id ?? '' });
  await settle(h);
  // Reading something is no news for the agent.
  expect(h.model.turns).toHaveLength(turns);
  expect(await run(h, 'Mailroom', tell(), 'OK.')).toEqual([]);
  expect(
    await run(h, 'Mailroom', tell({ reason: 'Overdue' }), 'OK.'),
  ).toHaveLength(1);
});

test('an answer reaches the agent that asked, once', async () => {
  await using h = await ready();
  const [item] = await run(h, 'Mailroom', ask(), 'OK.');
  expect(item).toMatchObject({ component: 'choice', needsYou: true });
  const heldId = item?.id ?? '';
  await expect(
    h.api.answer({ heldId, answer: 'Somebody else' }),
  ).rejects.toThrow('isn’t one of the answers');
  await h.api.answer({
    heldId,
    answer: 'Ortega and Sons',
    button: 'Ask for a better price',
  });
  await expect(
    h.api.answer({ heldId, answer: 'Bayline Plumbing' }),
  ).rejects.toThrow('already answered');
  // Right away, not half a minute later, and as the user's own words.
  await h.daemon.idle();
  expect(seen(h)).toContain(
    'Pick a water heater quote: Ortega and Sons. Ask for a better price.',
  );
  const turns = h.model.turns.length;
  await settle(h);
  expect(h.model.turns).toHaveLength(turns);
});

const status = {
  title: 'WordPress restarted again',
  reason: 'The health check failed at 3:12',
  topic: 'wordpress',
};
const offer = {
  label: 'Check that it’s up',
  does: 'open the site and tell you what it shows.',
};
const only = (h: Harness, id = '') =>
  h.api.state().held.find(held => held.id === id);

test('an offer is carried out when pressed, and its answer is on the item', async () => {
  await using h = await ready();
  const [item] = await run(h, 'Mailroom', tell({ ...status, offer }), 'OK.');
  expect(item).toMatchObject({ other: offer.label, does: offer.does });
  const heldId = item?.id ?? '';
  const paused = h.model.pause();
  h.model.script('Mailroom', 'It’s up. The home page opened.');
  await h.api.answer({ heldId, answer: offer.label });
  await paused.reached;
  expect(only(h, heldId)?.status).toBe('executing');
  paused.open();
  await h.daemon.idle();
  expect(seen(h)).toContain('Check that it’s up (about “WordPress restarted');
  expect(seen(h)).not.toContain('Nothing more to do');
  expect(only(h, heldId)).toMatchObject({
    status: 'done',
    result: 'It’s up. The home page opened.',
  });
});

test('an offer that was cut off says so, and can be pressed again', async () => {
  await using h = await ready();
  const [item] = await run(h, 'Mailroom', tell({ ...status, offer }), 'OK.');
  const heldId = item?.id ?? '';
  const paused = h.model.pause();
  await h.api.answer({ heldId, answer: offer.label });
  await paused.reached;
  const stopped = h.api.stop({ agentId: 'inbox' });
  paused.open();
  await stopped;
  await h.daemon.idle();
  expect(only(h, heldId)).toMatchObject({
    status: 'failed',
    result: 'Stopped.',
  });
  h.model.script('Mailroom', 'It’s up.');
  await h.api.answer({ heldId, answer: offer.label });
  await h.daemon.idle();
  expect(only(h, heldId)).toMatchObject({ status: 'done', result: 'It’s up.' });
});

test('nothing is told that the user can’t do anything about', async () => {
  await using h = await ready();
  const bare = tell({ ...status, facts: undefined });
  expect(await run(h, 'Mailroom', bare, 'OK.')).toEqual([]);
  expect(seen(h)).toContain('the user could do nothing about it');
});

test('an email the user should know about can be archived right there', async () => {
  await using h = await ready();
  const about = tell({ ...status, facts: undefined, emails: ['3'] });
  const [item] = await run(h, 'Mailroom', about, 'OK.');
  expect(item?.emails).toEqual([
    {
      id: '3',
      from: 'ParcelLine',
      subject: 'Delivered: your package',
      date: '2026-12-28T14:00:00Z',
      preview: 'Left at the front door at 2:14 pm.',
    },
  ]);
  const heldId = item?.id ?? '';
  await h.api.archive({ heldId });
  expect(h.mail.archived.map(({ id }) => id)).toEqual(['3']);
  expect(only(h, heldId)).toMatchObject({ status: 'done', answer: 'Archived' });
  await expect(h.api.archive({ heldId })).rejects.toThrow('already answered');
});

test('archiving instead of replying sends nothing', async () => {
  await using h = await ready();
  const reply = {
    call: 'reply_email',
    args: { replies: [{ id: '1', body: 'Thursday works.' }] },
  };
  const [item] = await run(h, 'Mailroom', [reply], 'OK.');
  const heldId = item?.id ?? '';
  await h.api.archive({ heldId });
  expect(h.mail.sent).toEqual([]);
  expect(h.mail.archived.map(({ id }) => id)).toEqual(['1']);
  await expect(
    h.api.approve({ heldId, include: ['1'], edits: {} }),
  ).rejects.toThrow('already answered');
  await settle(h);
  expect(seen(h)).toContain('Nothing was sent');
});

test('a problem leaves the list once it is fixed', async () => {
  await using h = await ready();
  const problem = {
    call: 'report_problem',
    args: {
      title: 'Your bank signed Money out',
      reason: 'The report stops at the 26th',
      topic: 'bank',
      fix: 'Sign in again',
    },
  };
  expect(await run(h, 'Mailroom', [problem], 'OK.')).toMatchObject([
    { component: 'problem', verb: { one: 'Sign in again' } },
  ]);
  const fixed = [
    { call: 'clear_item', args: { topic: 'bank', why: 'It works' } },
  ];
  expect(await run(h, 'Mailroom', fixed, 'OK.')).toEqual([]);
});

test('an agent in a loop can’t flood the list, or link to anything but https', async () => {
  await using h = await ready();
  const many = Array.from({ length: 105 }, (_, n) =>
    tell({ topic: `t${n}` }),
  ).flat();
  expect(await run(h, 'Mailroom', many, 'OK.')).toHaveLength(100);
  await run(
    h,
    'Mailroom',
    tell({ topic: 't1', link: { label: 'Open', url: 'file:///etc/hosts' } }),
    'OK.',
  );
  expect(h.api.state().held.some(({ link }) => link)).toBe(false);
});

test('an eval that follows real time can still file things', async () => {
  await using h = await ready();
  // As measured with performance.now(), which counts parts of a millisecond.
  h.clock.advance(1000.4);
  h.clock.advance(1000.4);
  expect(await run(h, 'Mailroom', tell(), 'OK.')).toHaveLength(1);
});

test('items leave on their own day', async () => {
  await using h = await ready();
  await run(h, 'Mailroom', tell({ until: '2026-12-29' }), 'OK.');
  // Nothing happens in between, so the hours needn't be lived through.
  h.clock.sleepUntil('2026-12-29T23:58:00-08:00');
  h.clock.advance(60_000);
  expect(await h.pending()).toHaveLength(1);
  h.clock.sleepUntil('2026-12-30T00:01:00-08:00');
  h.clock.advance(60_000);
  expect(await h.pending()).toEqual([]);
});

test('Main leaves things out, but never what needs an answer', async () => {
  await using h = await ready();
  await run(
    h,
    'Mailroom',
    [
      ...tell(),
      ...tell({ topic: 'digest', title: 'A digest came' }),
      ...tell({ topic: 'bike', title: 'Your bike dropped to $1,180' }),
      ...ask(),
      { call: 'archive_email', args: { ids: ['2'] } },
    ],
    'OK.',
  );
  await run(h, 'Main', [
    {
      call: 'publish_list',
      args: {
        summary: 'A quiet night.',
        needs_you: ['electric-bill'],
        good_to_know: ['bike'],
      },
    },
  ]);
  const state = h.api.state();
  expect(state.list).toMatchObject({
    topics: ['electric-bill', 'water-heater', 'archive-email', 'bike'],
    raised: ['electric-bill'],
  });
  expect(state.held.filter(({ status }) => status === 'cleared')).toMatchObject(
    [{ title: 'A digest came', cleared: { seen: false } }],
  );
});

test('ideas are rare, and a no is remembered', async () => {
  await using h = await ready();
  const idea = (topic: string) => [
    {
      call: 'suggest',
      args: { title: `Want an agent for ${topic}?`, reason: 'Often', topic },
    },
  ];
  const [dinners] = await run(h, 'Main', idea('dinners'), 'OK.');
  expect(dinners).toMatchObject({ component: 'suggestion', needsYou: false });
  expect(await run(h, 'Main', idea('travel'), 'OK.')).toHaveLength(1);
  await h.api.decline({ heldId: dinners?.id ?? '' });
  h.clock.sleepUntil(h.clock.now() + 7 * DAY + 60_000);
  expect(await run(h, 'Main', idea('dinners'), 'OK.')).toEqual([]);
  const [travel] = await run(h, 'Main', idea('travel'), 'OK.');
  await h.api.answer({ heldId: travel?.id ?? '', answer: 'Fewer ideas' });
  h.clock.sleepUntil(h.clock.now() + 7 * DAY);
  expect(await run(h, 'Main', idea('deals'), 'OK.')).toEqual([]);
  h.clock.sleepUntil(h.clock.now() + 8 * DAY);
  const [deals] = await run(h, 'Main', idea('deals'), 'OK.');
  // A yes is the user speaking, so Main may create the agent.
  h.model.script('Main', 'On it.');
  await h.api.answer({ heldId: deals?.id ?? '', answer: 'Set it up' });
  await h.daemon.idle();
  const { entries } = await h.api.conversation({ agentId: 'main' });
  expect(entries.findLast(({ kind }) => kind === 'user')).toMatchObject({
    text: 'Yes to “Want an agent for deals?” Set it up.',
  });
});

test('an agent can offer what to ask next, until the user says something', async () => {
  await using h = await ready();
  const offer = [
    {
      call: 'offer_next_steps',
      args: {
        message: 'Okay, open the brief\nand sum it up',
        ideas: ['Open the brief'],
      },
    },
  ];
  await run(h, 'Mailroom', offer, 'It starts in 15 minutes.');
  const now = await h.api.conversation({ agentId: 'inbox' });
  expect(now.ideas).toEqual(['Open the brief']);
  expect(now.suggestion).toBe('Okay, open the brief and sum it up');
  expect(now.entries.some(({ kind }) => kind === 'work')).toBe(false);
  await run(h, 'Mailroom', 'Sure.');
  const later = await h.api.conversation({ agentId: 'inbox' });
  expect(later.ideas).toEqual([]);
  expect(later.suggestion).toBeNull();
});

test('away for days: it goes quiet, pauses what nobody reads, then catches up', async () => {
  await using h = await ready();
  await h.api.seen();
  const { agentId } = await h.api.createAgent({ job: 'Watch deals' });
  await h.api.addTime({
    agentId,
    time: { kind: 'daily', time: '10:05', exact: true, task: 'Look for deals' },
  });
  let price = 100;
  const deal = () =>
    tell({ topic: 'bike', title: 'Bike', reason: `$${price--}` });
  for (let day = 0; day < 9; day += 1) {
    h.model.script('Watch deals', deal, 'OK.');
    await dayPasses(h);
  }
  const ran = h.model.turns.filter(t => t.system.includes('Watch deals,'));
  expect(ran).toHaveLength(14);
  expect(h.api.state().agents.find(({ id }) => id === agentId)?.paused).toBe(
    true,
  );
  await run(h, 'Mailroom', tell(), 'OK.');

  h.model.script('Main', [
    {
      call: 'publish_list',
      args: { summary: 'One bill.', needs_you: ['electric-bill'] },
    },
  ]);
  await h.api.seen();
  await h.daemon.idle();
  const state = h.api.state();
  expect(state.back).toEqual({ days: 9, awake: 8, paused: [agentId] });
  expect(state.held.filter(({ status }) => status === 'pending')).toHaveLength(
    1,
  );
  expect(state.held.filter(({ status }) => status === 'cleared')).toMatchObject(
    [{ title: 'Bike', cleared: { seen: false } }],
  );
  expect(state.list).toMatchObject({ summary: 'One bill.' });
  await h.api.updateAgent({ agentId, paused: false });
  expect(h.api.state().back?.paused).toEqual([]);
});

test('Main makes no new list for someone who isn’t reading it', async () => {
  await using h = await ready();
  await h.api.seen();
  h.system.idle = 3600;
  const lists: string[] = [];
  for (const night of ['28', '29', '30', '31']) {
    h.model.script('Mailroom', [{ call: 'list_new_email' }], 'OK.');
    h.clock.sleepUntil(`2026-12-${night}T22:00:00-08:00`);
    h.clock.advance(120_000);
    await h.daemon.idle();
    lists.push(h.api.state().list?.id ?? '');
  }
  expect(h.api.state().agents.find(({ id }) => id === 'inbox')?.paused).toBe(
    false,
  );
  expect(new Set(lists).size).toBe(2);
});

test('unsubscribing waits for a yes, and then tells the sender', async () => {
  await using h = await ready();
  const digest = h.mail.inbox.find(({ id }) => id === '2');
  const way = { how: 'press' as const, url: 'https://figma.example/u/1' };
  if (digest) digest.unsubscribe = way;
  const leave = { call: 'unsubscribe_email', args: { ids: ['1', '2', '99'] } };
  const [item] = await run(h, 'Mailroom', [leave], 'OK.');
  expect(item).toMatchObject({
    title: 'Unsubscribe from 1 sender',
    items: [{ label: 'Figma', detail: 'Tells figma.example', email: '2' }],
  });
  expect(seen(h)).toContain('Skipped 1: missing List-Unsubscribe header.');
  expect(seen(h)).toContain('Skipped 99: Gmail read failed.');
  expect(h.mail.unsubscribed).toEqual([]);
  const { id = '', items } = item ?? {};
  const include = items?.map(({ key }) => key) ?? [];
  await h.api.approve({ heldId: id, include, edits: {} });
  expect(h.mail.unsubscribed).toEqual([way]);
});

test('an ordinary unsubscribe link goes to the user without an automated request', async () => {
  await using h = await ready();
  const digest = h.mail.inbox.find(({ id }) => id === '2');
  const url = 'https://figma.example/preferences?id=1';
  if (digest) digest.html = `<a href="${url}">Unsubscribe</a>`;
  const leave = { call: 'unsubscribe_email', args: { ids: ['2'] } };
  const [item] = await run(h, 'Mailroom', [leave], 'OK.');

  expect(item).toMatchObject({
    title: 'Unsubscribe from Figma',
    needsYou: true,
    link: { label: 'Open unsubscribe page', url },
    items: [],
  });
  expect(seen(h)).toContain('Manual 2: user must open the link on their list.');
  expect(seen(h)).not.toContain(url);
  expect(h.mail.unsubscribed).toEqual([]);

  await h.api.answer({ heldId: item?.id ?? '', answer: 'Opened' });
  expect(await run(h, 'Mailroom', [leave], 'OK.')).toEqual([]);
  const updatedUrl = 'https://figma.example/preferences?id=2';
  if (digest) digest.html = `<a href="${updatedUrl}">Unsubscribe</a>`;
  expect(await run(h, 'Mailroom', [leave], 'OK.')).toMatchObject([
    { link: { url: updatedUrl } },
  ]);
});

test('the model is told what each piece of text is for and how long to make it', async () => {
  await using h = await ready();
  await run(h, 'Mailroom', 'OK.');
  const mailroom = h.model.turns.at(-1)?.inputs ?? {};
  await run(h, 'Main', 'OK.');
  const inputs = { ...mailroom, ...h.model.turns.at(-1)?.inputs };

  const hint = (tool: string, path: string) =>
    ['properties', ...path.split('.'), 'description'].reduce<unknown>(
      (at, key) => (at as Record<string, unknown> | undefined)?.[key],
      inputs[tool],
    );
  for (const [tool, path] of [
    ['tell_user', 'title'],
    ['tell_user', 'reason'],
    ['tell_user', 'facts.items.properties.name'],
    ['tell_user', 'facts.items.properties.value'],
    ['tell_user', 'offer.properties.label'],
    ['tell_user', 'offer.properties.does'],
    ['ask_user', 'answers.items.properties.name'],
    ['ask_user', 'answers.items.properties.detail'],
    ['ask_user', 'answers.items.properties.value'],
    ['ask_user', 'button'],
    ['ask_user', 'other_button'],
    ['report_problem', 'fix'],
    ['suggest', 'title'],
    ['suggest', 'reason'],
    ['offer_next_steps', 'ideas.items'],
    ['build_tool', 'title'],
    ['build_tool', 'about'],
    ['build_component', 'about'],
    ['show_page', 'headline'],
    ['show_page', 'buttons.items'],
  ] as const)
    expect
      .soft(hint(tool, path), `${tool} ${path}`)
      .toMatch(/\w.* Aim for under \d+ characters\.$/s);
});

test('text that runs long is kept whole', async () => {
  await using h = await ready();
  const title = 'Fly into Shanghai and home from Hong Kong. '.repeat(4).trim();
  const reason = 'It avoids doubling back after Shenzhen. '.repeat(8).trim();
  const value = 'Cathay advertised March 25 to April 5 at $1,373 each. '
    .repeat(6)
    .trim();
  const does = 'compare both routes on the same dates for two adults. '
    .repeat(5)
    .trim();
  const [item] = await run(
    h,
    'Mailroom',
    tell({
      title,
      reason: `  ${reason}  `,
      facts: [{ name: 'Hong Kong round trip', value }],
      offer: { label: 'Compare the two routes for two adults', does },
    }),
    'OK.',
  );
  expect(item).toMatchObject({
    title,
    reason,
    rows: [{ name: 'Hong Kong round trip', value }],
    other: 'Compare the two routes for two adults',
    does,
  });
});

const fields: Record<string, string | boolean | string[]>[] = [
  { label: 'Budget in dollars', type: 'number' },
  { label: 'Leave on', type: 'date' },
  { label: 'Pace', type: 'choice', choices: ['Slow', 'Full days'] },
  { label: 'Like', type: 'choices', choices: ['Food', 'Art', 'Beach'] },
  { label: 'Anything else', type: 'text', optional: true },
];
const askAbout = (more: { fields?: typeof fields }) => ({
  call: 'ask_user',
  args: {
    title: 'A few things about Lisbon',
    reason: 'So I compare the right trips',
    topic: 'lisbon',
    ...more,
  },
});

test('an agent asks several things at once, and hears the answers', async () => {
  await using h = await ready();
  h.model.script('Mailroom', [askAbout({ fields })], 'Asked.');
  await h.api.runAgent({ agentId: 'inbox' });
  const [item] = await h.pending();
  expect(item).toMatchObject({ component: 'form', needsYou: true });
  const heldId = item?.id ?? '';
  const names = item?.form?.fields.map(({ name }) => name) ?? [];
  const [budget = '', leave = '', pace = '', like = '', other = ''] = names;
  const good = {
    [budget]: 1800,
    [leave]: '2027-03-02',
    [pace]: 'Slow',
    [like]: ['Food', 'Beach'],
  };
  for (const [values, why] of [
    [{ ...good, [budget]: 'lots' }, 'Budget in dollars'],
    [{ ...good, [leave]: '2027-02-31' }, 'Leave on'],
    [{ ...good, [pace]: 'Fast' }, 'Pace'],
    [{ [budget]: 1 }, 'Leave on'],
    [{ ...good, extra: 'x' }, 'isn’t asked for'],
  ] as const)
    await expect(h.api.answerForm({ heldId, values })).rejects.toThrow(why);
  await h.api.answerForm({ heldId, values: { ...good, [other]: '' } });
  await expect(h.api.answerForm({ heldId, values: good })).rejects.toThrow(
    'already answered',
  );
  await h.daemon.idle();
  expect(h.model.turns.at(-1)?.seen).toContain(
    String.raw`A few things about Lisbon\nBudget in dollars: 1800\nLeave on: 2027-03-02\nPace: Slow\nLike: Food, Beach`,
  );
  expect(h.api.state().held.find(({ id }) => id === heldId)).toMatchObject({
    status: 'done',
    form: { values: good },
  });
});

test('a question needs answers to pick from or fields to fill in', async () => {
  await using h = await ready();
  h.model.script('Mailroom', [askAbout({})], 'OK.');
  await h.api.runAgent({ agentId: 'inbox' });
  expect(await h.pending()).toEqual([]);
  expect(seen(h)).toContain('Not added');
});
