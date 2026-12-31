import { readdir } from 'node:fs/promises';
import { startHarness, type Harness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';

const MINUTE = 60_000;

async function ready() {
  const h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  await h.daemon.idle();
  return h;
}

async function pass(h: Harness, until: string) {
  const end = new Date(until).getTime();
  while (h.clock.now() < end) {
    h.clock.advance(Math.min(MINUTE, end - h.clock.now()));
    await h.daemon.idle();
  }
}

const said = async (h: Harness, agentId: string) =>
  (await h.api.conversation({ agentId })).entries.flatMap(entry =>
    entry.kind === 'agent' ? [entry.text] : [],
  );

const create = (more = {}) => [
  {
    call: 'create_agent',
    args: {
      name: 'House',
      instructions: 'Get quotes for the fence.',
      ...more,
    },
  },
];

test('the user can make an agent, talk to it and remove it', async () => {
  await using h = await ready();
  const { agentId } = await h.api.createAgent({
    job: 'watch for new job openings',
  });
  const agent = await h.api.agent({ agentId });
  expect(agent.instructions).toBe('Watch for new job openings');
  // It can look, and has to ask before it acts.
  expect(agent.allowed).toContain('Read messages');
  expect(agent.asks).toContain('Archive');
  h.model.script('Watch for new job openings', 'Which kind of job?');
  await h.api.send({ agentId, text: 'Hi' });
  await h.daemon.idle();
  expect(await said(h, agentId)).toEqual(['Which kind of job?']);

  await h.api.archiveAgent({ agentId });
  expect(h.api.state().agents.map(({ id }) => id)).toEqual(['main', 'inbox']);
  await expect(h.api.archiveAgent({ agentId: 'main' })).rejects.toThrow();

  // The next one with the same name starts from nothing.
  const next = await h.api.createAgent({ job: 'watch for new job openings' });
  expect(next.agentId).not.toBe(agentId);
  expect(await said(h, next.agentId)).toEqual([]);
});

test('Main creates an agent the user asked for', async () => {
  await using h = await ready();
  h.model.script('Main', create(), 'House is ready.');
  await h.api.send({ agentId: 'main', text: 'Make an agent for the house' });
  await h.daemon.idle();
  expect(h.api.state().agents.map(({ name }) => name)).toContain('House');
});

test('an agent nobody asked for waits for a yes, and shows what it could do', async () => {
  await using h = await ready();
  // Mailroom may only ask for lasting agents.
  h.model.script('Mailroom', create(), 'I suggested one.');
  await h.api.runAgent({ agentId: 'inbox' });
  const [held] = await h.pending();
  expect(held?.title).toBe('Create an agent called House');
  expect(held?.items[0]?.body).toContain('Get quotes for the fence.');
  expect(held?.items[0]?.proposedAgent).toMatchObject({
    name: 'House',
    instructions: 'Get quotes for the fence.',
    allowed: [],
    asks: [],
    denied: [],
  });
  expect(h.api.state().agents).toHaveLength(2);
  await h.api.approve({
    heldId: held?.id ?? '',
    include: ['House'],
    edits: {},
  });
  await h.restart();
  const approved = h.api.state().held.find(item => item.id === held?.id);
  expect(approved?.items[0]?.createdAgentId).toBe('house');
  expect(approved?.items[0]?.proposedAgent).toEqual(
    held?.items[0]?.proposedAgent,
  );
  expect(h.api.state().agents.map(({ name }) => name)).toContain('House');
});

test('an agent can’t give away access it doesn’t have', async () => {
  await using h = await ready();
  // Main may create agents, but has no access to Gmail itself.
  h.model.script('Main', create({ needs: ['gmail'] }), 'Asked.');
  await h.api.send({ agentId: 'main', text: 'Make one that reads my email' });
  expect(await h.pending()).toHaveLength(1);
  expect(h.api.state().agents).toHaveLength(2);
});

test('a temporary agent leaves after its last day', async () => {
  await using h = await ready();
  h.model.script('Main', create({ temporary_until: '2026-12-29' }), 'Done.');
  await h.api.send({ agentId: 'main', text: 'Get me fence quotes' });
  await h.daemon.idle();
  expect(h.api.state().agents).toMatchObject([
    {},
    { id: 'house', temporary: true },
    {},
  ]);
  await pass(h, '2026-12-28T10:05:00-08:00');
  expect(h.api.state().agents).toHaveLength(3);
  h.clock.sleepUntil('2026-12-30T00:01:00-08:00');
  await pass(h, '2026-12-30T00:03:00-08:00');
  expect(h.api.state().agents).toHaveLength(2);
});

test('agents ask each other, and the answer comes back', async () => {
  await using h = await ready();
  const handoff = 'Who wrote?\nCheck the past week.';
  h.model.script(
    'Main',
    [{ call: 'message_agent', args: { agent: 'inbox', text: handoff } }],
    'Mailroom is on it.',
    ({ seen }) => {
      expect(seen).toContain('Mailroom answered: Priya wrote.');
      return 'Priya wrote.';
    },
  );
  h.model.script('Mailroom', ({ seen }) => {
    expect(seen).toContain('Main asks: Who wrote?');
    expect(seen).toContain('Check the past week.');
    return 'Priya wrote.';
  });
  await h.api.send({ agentId: 'main', text: 'Who wrote to me?' });
  await h.daemon.idle();
  expect(await said(h, 'main')).toEqual(['Mailroom is on it.', 'Priya wrote.']);
  await h.restart();
  for (const [agentId, title, causeAgent] of [
    ['main', 'Sent to Mailroom', 'inbox'],
    ['inbox', 'Main sent a message', 'main'],
  ] as const) {
    const { entries } = await h.api.conversation({ agentId });
    expect(entries.filter(entry => entry.kind === 'agent-message')).toEqual([
      expect.objectContaining({ title, text: handoff, causeAgent }),
    ]);
  }
});

const CUT_OFF = 'The reply ran out of room and was cut off.';
const problems = async (h: Harness, agentId: string) =>
  (await h.api.conversation({ agentId })).entries.flatMap(entry =>
    entry.kind === 'error' ? [entry.text] : [],
  );

test('a run whose reply is cut off counts as failed, and Main hears so', async () => {
  await using h = await ready();
  h.model.script(
    'Mailroom',
    [{ call: 'list_new_email' }],
    // Half a page, so the tool never runs.
    { cutOff: [{ call: 'show_page', args: { name: 'Flights' } }] },
  );
  h.model.script(
    'Main',
    [{ call: 'run_agent', args: { agent: 'inbox' } }],
    'Mailroom is running.',
    ({ seen }) => {
      expect(seen).toContain(`Run outcome for Mailroom: ${CUT_OFF}`);
      return 'Mailroom was cut off.';
    },
  );
  await h.api.send({ agentId: 'main', text: 'Run Mailroom' });
  await h.daemon.idle();
  expect(h.model.unused()).toEqual([]);
  const { entries, digests } = await h.api.conversation({ agentId: 'inbox' });
  expect(digests).toEqual([]);
  expect(entries.slice(-2)).toMatchObject([
    {
      kind: 'work',
      steps: [{}, { title: 'Tried to make a page', note: 'Didn’t work' }],
    },
    { kind: 'error', text: CUT_OFF },
  ]);
});

test('a chat answer that is cut off says so, and still does later', async () => {
  await using h = await ready();
  h.model.script('Mailroom', { cutOff: 'Priya wrote and' }, 'She said yes.');
  await h.api.send({ agentId: 'inbox', text: 'Who wrote?' });
  await h.daemon.idle();
  expect(await said(h, 'inbox')).toEqual(['Priya wrote and']);
  expect(await problems(h, 'inbox')).toEqual([CUT_OFF]);

  await h.api.send({ agentId: 'inbox', text: 'And?' });
  await h.daemon.idle();
  const { entries } = await h.api.conversation({ agentId: 'inbox' });
  expect(entries.map(({ kind }) => kind)).toEqual([
    'user',
    'agent',
    'error',
    'user',
    'agent',
  ]);
});

test('an agent that asked another hears that the answer was cut off', async () => {
  await using h = await ready();
  h.model.script(
    'Main',
    [{ call: 'message_agent', args: { agent: 'inbox', text: 'Who wrote?' } }],
    'Mailroom is on it.',
    ({ seen }) => {
      expect(seen).toContain(`Mailroom answered: ${CUT_OFF}`);
      return 'Mailroom was cut off.';
    },
  );
  h.model.script('Mailroom', { cutOff: 'Priya wrote and' });
  await h.api.send({ agentId: 'main', text: 'Who wrote to me?' });
  await h.daemon.idle();
  expect(h.model.unused()).toEqual([]);
  expect(await said(h, 'main')).toEqual([
    'Mailroom is on it.',
    'Mailroom was cut off.',
  ]);
});

test('a chat keeps the instructions its first run used', async () => {
  await using h = await ready();
  const { agentId } = await h.api.createAgent({ job: 'watch the bike' });
  const original = async () =>
    (await h.api.conversation({ agentId })).instructions;
  expect(await original()).toBe('Watch the bike');

  await h.api.setInstructions({ agentId, text: 'Watch the red bike.' });
  h.clock.advance(60_000);
  h.model.script('Watch the bike', 'It’s $1,180 today.');
  await h.api.runAgent({ agentId });
  await h.daemon.idle();
  h.clock.advance(60_000);
  await h.api.setInstructions({ agentId, text: 'Watch the blue bike.' });
  await h.api.setInstructions({ agentId, text: 'Watch every bike.' });
  expect(await original()).toBe('Watch the red bike.');
  await h.restart();
  expect(await original()).toBe('Watch the red bike.');

  const main = await h.api.conversation({ agentId: 'main' });
  expect(main.instructions).toBeUndefined();
});

test('agents that keep writing to each other are stopped', async () => {
  await using h = await ready();
  const again = [
    { call: 'message_agent', args: { agent: 'inbox', text: 'And now?' } },
  ];
  for (let n = 0; n < 12; n += 1) h.model.script('Main', again, 'Asked.');
  await h.api.send({ agentId: 'main', text: 'Ask Mailroom' });
  await h.daemon.idle();
  const asked = h.model.turns.filter(({ seen }) => seen.includes('Main asks:'));
  expect(asked).toHaveLength(5);
  const { entries } = await h.api.conversation({ agentId: 'main' });
  expect(entries.filter(entry => entry.kind === 'agent-message')).toHaveLength(
    5,
  );
});

test('Main receives the outcome of each Mailroom run it starts', async () => {
  await using h = await ready();
  const start = [{ call: 'run_agent', args: { agent: 'inbox' } }];
  h.mail.offline = true;
  h.model.script('Mailroom', [{ call: 'list_new_email' }], 'I checked.');
  h.model.script('Main', start, 'Mailroom is running.', ({ seen }) => {
    expect(seen).toContain('Run outcome for Mailroom: Gmail didn’t answer.');
    return 'Mailroom couldn’t reach Gmail.';
  });
  await h.api.send({ agentId: 'main', text: 'Run Mailroom' });
  await h.daemon.idle();

  h.mail.offline = false;
  h.model.script('Mailroom', 'No new emails to sort.');
  h.model.script('Main', start, 'Mailroom is running again.', ({ seen }) => {
    expect(seen).toContain('Run outcome for Mailroom: No new emails to sort.');
    return 'Mailroom finished. There’s nothing new to sort.';
  });
  await h.api.send({ agentId: 'main', text: 'Run it again' });
  await h.daemon.idle();

  expect(await said(h, 'main')).toEqual([
    'Mailroom is running.',
    'Mailroom couldn’t reach Gmail.',
    'Mailroom is running again.',
    'Mailroom finished. There’s nothing new to sort.',
  ]);
  expect(await said(h, 'inbox')).toEqual([
    'I checked.',
    'No new emails to sort.',
  ]);
  const { entries } = await h.api.conversation({ agentId: 'main' });
  expect(entries.filter(entry => entry.kind === 'note')).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        text: 'Update from Mailroom',
        causeAgent: 'inbox',
      }),
    ]),
  );
});

test('Main can resume a run after it hears that a pending edit was applied', async () => {
  await using h = await ready();
  const agentId = 'inbox';
  const before = (await h.api.agent({ agentId })).instructions;
  const proposed = 'Look for newsletters worth unsubscribing from.';
  const approved = 'Look for recurring newsletters worth unsubscribing from.';
  h.model.script(
    'Main',
    [
      {
        call: 'edit_instructions',
        args: { agent: agentId, instructions: proposed },
      },
    ],
    ({ seen, system }) => {
      expect(seen).toContain('The held action has not happened yet.');
      expect(system).toContain(
        'wait until the new instructions are saved before starting the run',
      );
      return 'I’ll run Mailroom once you approve the edit.';
    },
  );
  await h.api.send({
    agentId: 'main',
    text: 'Update Mailroom, then run it again.',
  });
  const [held] = await h.pending();
  expect(held?.title).toBe('Change Mailroom’s instructions');
  expect(h.model.heard('Mailroom')).toEqual([]);
  expect((await h.api.agent({ agentId })).instructions).toBe(before);

  await h.restart();
  h.model.script('Mailroom', ({ system }) => {
    expect(system).toContain(approved);
    return 'I checked for recurring newsletters.';
  });
  h.model.script(
    'Main',
    ({ seen }) => {
      expect(seen).toContain('The user approved');
      expect(seen).toContain('Change Mailroom’s instructions');
      expect(seen).toContain('Mailroom: done');
      expect(seen).toContain('Resume the user’s original request');
      return [{ call: 'run_agent', args: { agent: agentId } }];
    },
    'Mailroom is running.',
    ({ seen }) => {
      expect(seen).toContain(
        'Run outcome for Mailroom: I checked for recurring newsletters.',
      );
      return 'Mailroom finished the check.';
    },
  );
  await h.api.approve({
    heldId: held?.id ?? '',
    include: [agentId],
    edits: { [agentId]: approved },
  });
  expect((await h.api.agent({ agentId })).instructions).toBe(approved);
  expect(h.model.heard('Mailroom')).toEqual([]);
  h.clock.advance(MINUTE);
  await h.daemon.idle();
  expect(await said(h, 'inbox')).toEqual([
    'I checked for recurring newsletters.',
  ]);
  expect(await said(h, 'main')).toContain('Mailroom finished the check.');
});

test('a helper reads for the agent but can’t act', async () => {
  await using h = await ready();
  h.model.script(
    'Mailroom',
    [
      {
        call: 'task',
        args: {
          description: 'Read one email',
          prompt: 'What does email 1 want?',
          agent: 'helper',
        },
      },
    ],
    'She wants Thursday.',
  );
  let tools: string[] = [];
  h.model.helper(turn => {
    ({ tools } = turn);
    return 'Priya wants Thursday at 2:00.';
  });
  await h.api.send({ agentId: 'inbox', text: 'What does Priya want?' });
  await h.daemon.idle();
  expect(await said(h, 'inbox')).toEqual(['She wants Thursday.']);
  expect(tools.sort()).toEqual(['read_email', 'search_email']);
});

test('one-off, repeating and exact times', async () => {
  await using h = await ready();
  const { agentId } = await h.api.createAgent({ job: 'Watch the bike' });
  const add = (time: Parameters<typeof h.api.addTime>[0]['time']) =>
    h.api.addTime({ agentId, time });
  await add({ kind: 'once', date: '2026-12-28', time: '16:00', task: 'Look' });
  await add({
    kind: 'daily',
    time: '12:00',
    days: [1, 2, 3, 4, 5],
    exact: true,
    task: 'Noon check',
  });
  const { times } = await h.api.agent({ agentId });
  expect(times.map(({ when }) => when)).toEqual([
    'Today around 4 pm',
    'Every weekday at 12 pm',
  ]);
  const ran = () =>
    h.model.turns.flatMap(
      ({ seen }) => /Do this now: ([^.]+)/.exec(seen)?.[1] ?? [],
    );

  // The user is at the Mac. Only the exact time starts anyway.
  h.system.idle = 0;
  await pass(h, '2026-12-28T11:59:00-08:00');
  expect(ran()).toEqual([]);
  await pass(h, '2026-12-28T16:30:00-08:00');
  expect(ran()).toEqual(['Noon check']);

  h.system.idle = 3600;
  await pass(h, '2026-12-28T16:32:00-08:00');
  expect(ran()).toEqual(['Noon check', 'Look']);
  // Done once, so it is off the list.
  expect((await h.api.agent({ agentId })).times).toHaveLength(1);
});

test('a time that passed before it was added is not made up', async () => {
  await using h = await ready();
  h.system.idle = 3600;
  const { agentId } = await h.api.createAgent({ job: 'Watch the bike' });
  await h.api.addTime({
    agentId,
    time: { kind: 'daily', time: '09:00', task: 'Look' },
  });
  await expect(
    h.api.addTime({
      agentId,
      time: { kind: 'once', date: '2026-12-28', time: '09:00', task: 'Look' },
    }),
  ).rejects.toThrow('already passed');
  await pass(h, '2026-12-28T10:05:00-08:00');
  expect(h.model.turns).toEqual([]);
});

test('an agent changes its own times by chat', async () => {
  await using h = await ready();
  h.model.script(
    'Mailroom',
    [
      {
        call: 'add_time',
        args: {
          repeat: 'once',
          date: '2026-12-29',
          time: '16:00',
          task: 'Look for the invoice',
        },
      },
    ],
    'I’ll look tomorrow.',
  );
  await h.api.send({ agentId: 'inbox', text: 'Check again tomorrow at 4' });
  await h.daemon.idle();
  const { times } = await h.api.agent({ agentId: 'inbox' });
  expect(times.map(({ when }) => when)).toEqual([
    'Every night, any time before 6 am',
    'Tomorrow around 4 pm',
  ]);
});

test('tokens are counted by provider and by agent, helpers included', async () => {
  await using h = await ready();
  const task = { description: 'Read', prompt: 'Read 1', agent: 'helper' };
  h.model.script('Mailroom', [{ call: 'task', args: task }], 'Done.');
  h.model.helper('Thursday.');
  await h.api.send({ agentId: 'inbox', text: 'What does Priya want?' });
  await h.api.send({ agentId: 'main', text: 'Hi' });
  await h.daemon.idle();
  const all = (use: { input: number; cached: number; output: number }) =>
    use.input + use.cached + use.output;
  const use = await h.api.usage({ days: 1 });
  expect(use.providers.map(({ name }) => name)).toEqual(['Ollama']);
  // Nothing is left over that nobody seems to have used.
  expect(use.agents.map(({ name }) => name).sort()).toEqual([
    'Mailroom',
    'Main',
  ]);
  const total = use.agents.reduce((sum, agent) => sum + all(agent), 0);
  expect(use.providers.reduce((sum, each) => sum + all(each), 0)).toBe(total);
  const { tokens } = await h.api.conversation({ agentId: 'inbox' });
  const mail = use.agents.find(({ id }) => id === 'inbox');
  // More than its own chat shows: the helper read too.
  expect(mail && all(mail)).toBeGreaterThan(tokens);

  h.clock.sleepUntil(h.clock.now() + 3 * 24 * 60 * 60_000);
  expect((await h.api.usage({ days: 2 })).agents).toEqual([]);
  await h.api.resetSetup();
  expect((await h.api.usage({ days: null })).agents).toHaveLength(2);
});

test('an agent can be renamed, once per name, and back', async () => {
  await using h = await ready();
  await h.api.updateAgent({ agentId: 'inbox', name: '  Postie ' });
  const name = () => h.api.state().agents.find(a => a.id === 'inbox')?.name;
  expect(name()).toBe('Postie');
  h.model.script('Postie', 'Here.');
  await h.api.send({ agentId: 'inbox', text: 'Hi' });
  await h.daemon.idle();
  expect(await said(h, 'inbox')).toContain('Here.');
  await expect(
    h.api.updateAgent({ agentId: 'inbox', name: 'main' }),
  ).rejects.toThrow('already is an agent');
  await expect(
    h.api.updateAgent({ agentId: 'main', name: 'Boss' }),
  ).rejects.toThrow('keeps its name');
  const [change] = h.api.state().changes;
  await h.api.undo({ changeId: change?.id ?? 0 });
  expect(name()).toBe('Mailroom');
});

test('an archived agent comes back as it was, and carries on from there', async () => {
  await using h = await ready();
  h.model.script('Mailroom', 'Noted.');
  await h.api.send({ agentId: 'inbox', text: 'Call me Maya' });
  await h.daemon.idle();
  await h.api.setMemory({ agentId: 'inbox', text: 'Goes by Maya' });
  await h.api.addTime({
    agentId: 'inbox',
    time: { kind: 'once', date: '2026-12-29', time: '09:00', task: 'Look' },
  });
  await h.api.archiveAgent({ agentId: 'inbox' });
  expect(h.api.state()).toMatchObject({
    agents: [{ id: 'main' }],
    archived: [{ id: 'inbox', name: 'Mailroom', archivedAt: h.clock.now() }],
  });
  // Two nights and its one time go by.
  h.system.idle = 3600;
  h.clock.sleepUntil(h.clock.now() + 2 * 24 * 60 * 60_000);
  await h.daemon.idle();
  await h.restart();
  await h.daemon.idle();
  expect(h.api.state().runs).toEqual([]);

  // Someone else has its name by now.
  const other = await h.api.createAgent({ job: 'Read the news' });
  await h.api.updateAgent({ agentId: other.agentId, name: 'Mailroom' });
  await h.api.restoreAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  expect(h.api.state().archived).toEqual([]);
  expect(h.api.state().missed).toBeNull();
  const back = await h.api.agent({ agentId: 'inbox' });
  expect(back).toMatchObject({ name: 'Mailroom 2', memory: 'Goes by Maya' });
  expect(back.times).toHaveLength(1);
  expect(await said(h, 'inbox')).toContain('Noted.');
});

test('a temporary agent is archived after its last day, and can stay', async () => {
  await using h = await ready();
  await h.api.updateAgent({ agentId: 'inbox', until: '2026-12-28' });
  h.clock.sleepUntil('2026-12-30T00:01:00-08:00');
  await pass(h, '2026-12-30T00:03:00-08:00');
  expect(h.api.state().archived).toMatchObject([{ id: 'inbox' }]);
  await h.api.restoreAgent({ agentId: 'inbox' });
  h.clock.advance(5 * 60_000);
  await h.daemon.idle();
  expect(h.api.state().agents).toMatchObject([
    { id: 'main' },
    { id: 'inbox', temporary: false },
  ]);
});

test('only an archived agent can be deleted, and nothing of it is left', async () => {
  await using h = await ready();
  h.model.script('Mailroom', 'A secret word.');
  await h.api.send({ agentId: 'inbox', text: 'Hi' });
  await h.daemon.idle();
  await expect(h.api.deleteAgent({ agentId: 'inbox' })).rejects.toThrow(
    'isn’t in the archive',
  );
  await h.api.archiveAgent({ agentId: 'inbox' });
  await h.api.deleteAgent({ agentId: 'inbox' });
  expect(h.api.state().archived).toEqual([]);
  const left = (await readdir(h.root, { recursive: true })).filter(name =>
    /(^|\/)inbox(\.|$|\/)/.test(name),
  );
  expect(left).toEqual([]);
  // Its tokens were still used.
  const { agents } = await h.api.usage({ days: null });
  expect(agents.map(({ name }) => name)).toContain('Mailroom, deleted');
  await h.restart();
  // Its id is never used again, so nobody takes over what it was.
  const next = await h.api.createAgent({ job: 'inbox' });
  expect(next.agentId).toBe('inbox-2');
});

const constellation = {
  stars: [
    [0, 1],
    [3, 0],
    [10, 4],
    [7, 8],
    [2, 7],
  ],
  lines: [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
  ],
};

test('a model can draw a constellation that survives renaming and restarting', async () => {
  await using h = await ready();
  h.model.script('Main', create({ constellation }), 'Done.');
  await h.api.send({ agentId: 'main', text: 'Make an agent for the house' });
  await h.daemon.idle();
  const icon = () =>
    h.api.state().agents.find(({ id }) => id === 'house')?.icon;
  expect(icon()).toEqual(constellation);
  await h.api.updateAgent({ agentId: 'house', name: 'Fence' });
  await h.restart();
  expect(icon()).toEqual(constellation);
  expect(h.model.turns).toHaveLength(2);
});

test.each([
  null,
  'some stars',
  { ...constellation, lines: [[0, 5]] },
  { ...constellation, lines: [[0, 1, 2]] },
  { ...constellation, stars: [...constellation.stars.slice(0, 4), [7, 8]] },
  { ...constellation, stars: [...constellation.stars.slice(0, 4), [11, 4]] },
  { ...constellation, stars: [...constellation.stars.slice(0, 4), [3, 0.5]] },
])(
  'an unusable constellation %j leaves shape selection to Nightwatch',
  async constellation => {
    await using h = await ready();
    h.model.script('Main', create({ constellation }), 'Done.');
    await h.api.send({ agentId: 'main', text: 'Make an agent for the house' });
    await h.daemon.idle();
    expect(h.api.state().agents.find(({ id }) => id === 'house')?.icon).toBe(
      'house',
    );
  },
);
