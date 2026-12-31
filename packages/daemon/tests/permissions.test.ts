import { startHarness, type Harness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';

const reply = (id = '1', body = 'Thursday works.') => ({
  call: 'reply_email',
  args: { replies: [{ id, body }] },
});
const archive = (...ids: string[]) => ({
  call: 'archive_email',
  args: { ids },
});

async function ready() {
  const h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  await h.daemon.idle();
  return h;
}
const runInbox = async (
  h: Harness,
  ...script: Parameters<Harness['model']['script']>[1][]
) => {
  h.model.script('Mailroom', ...script);
  await h.api.runAgent({ agentId: 'inbox' });
  return h.pending();
};
const set = (
  h: Harness,
  connection: string,
  actions: string[],
  access: 'allow' | 'ask' | 'deny',
  agentId = 'inbox',
) => h.api.setAccess({ agentId, connection, actions, access });
const approveAll = async (h: Harness) => {
  for (const { id, items } of await h.pending())
    await h.api.approve({
      heldId: id,
      include: items.map(i => i.key),
      edits: {},
    });
};
const id = (item: { id: string } | undefined) => item?.id ?? '';
const held = (h: Harness, wanted: string) =>
  h.api.state().held.find(item => item.id === wanted);

test('the page shows every action with what it is set to', async () => {
  await using h = await ready();
  const { connections } = await h.api.permissions({ agentId: 'inbox' });
  expect(connections.map(({ name }) => name)).toEqual([
    'Gmail',
    'Web',
    'Your agents',
    'Skills',
    'Mailroom itself',
  ]);
  const [gmail] = connections;
  expect(gmail).toMatchObject({ on: true, canSwitch: true });
  expect(gmail?.groups.map(({ name }) => name)).toEqual([
    'Read-only',
    'Reversible',
    'Non-reversible',
  ]);
  const main = await h.api.permissions({ agentId: 'main' });
  expect(main.connections.find(({ id }) => id === 'gmail')).toMatchObject({
    on: false,
    note: 'Off. Main asks Mailroom.',
  });
});

test('allow, ask and deny change what happens', async () => {
  await using h = await ready();
  await set(h, 'gmail', ['archive'], 'allow');
  await set(h, 'gmail', ['reply'], 'deny');
  expect(await runInbox(h, [archive('2'), reply()], 'Done.')).toEqual([]);
  expect(h.mail.archived.map(({ id }) => id)).toEqual(['2']);
  expect(h.mail.sent).toEqual([]);
  await expect(set(h, 'gmail', ['launch'], 'allow')).rejects.toThrow();
});

test('switching a connection off stops an agent in the middle of its work', async () => {
  await using h = await ready();
  await runInbox(
    h,
    async () => {
      await h.api.switchConnection({
        agentId: 'inbox',
        connection: 'gmail',
        on: false,
      });
      return [{ call: 'read_email', args: { ids: ['1'] } }];
    },
    'Stopped.',
  );
  expect(h.model.turns.at(-1)?.seen).toContain('switched off');
  expect(h.model.turns.at(-1)?.seen).not.toContain('Does Thursday');
});

test('denying an action takes back what was waiting for a yes', async () => {
  await using h = await ready();
  expect(await runInbox(h, [reply(), archive('2')], 'Done.')).toHaveLength(2);
  await set(h, 'gmail', ['reply'], 'deny');
  expect((await h.pending()).map(({ action }) => action)).toEqual([
    'gmail.archive',
  ]);
});

test('ask on a read waits, then lets it look for a day', async () => {
  await using h = await ready();
  await set(h, 'gmail', ['read'], 'ask');
  const read = { call: 'read_email', args: { ids: ['1'] } };
  const [waiting] = await runInbox(h, [read], 'I asked.');
  expect(waiting?.title).toBe('Let Mailroom read messages');
  expect(h.model.turns.at(-1)?.seen).not.toContain('Does Thursday');
  h.model.script(
    'Mailroom',
    ({ seen }) => {
      expect(seen).toContain(
        'Access is granted. Make the original tool call if it is still needed.',
      );
      return [read];
    },
    'Read it.',
  );
  await approveAll(h);
  h.clock.advance(31_000);
  await h.daemon.idle();
  expect(h.model.turns.at(-1)?.seen).toContain('Does Thursday');
  h.clock.sleepUntil(h.clock.now() + 25 * 60 * 60_000);
  h.clock.advance(60_000);
  expect(await runInbox(h, [read], 'Asked again.')).toHaveLength(1);
});

test('ask on a draft holds that exact draft', async () => {
  await using h = await ready();
  await set(h, 'gmail', ['draft'], 'ask');
  await runInbox(
    h,
    [{ call: 'draft_reply', args: { id: '1', body: 'See you then.' } }],
    'Asked.',
  );
  expect(h.mail.drafts).toEqual([]);
  expect((await h.pending())[0]?.items[0]?.body).toContain('See you then.');
  await approveAll(h);
  expect(h.mail.drafts).toEqual([{ id: '1', body: 'See you then.' }]);
});

test('don’t ask again covers those people and that action only', async () => {
  await using h = await ready();
  h.mail.inbox.push({
    id: '4',
    subject: 'Hello',
    text: 'Can you help?',
    date: '2026-12-28T17:00:00Z',
    from: { name: 'Dana Cho', email: 'dana@else.example' },
  });
  const [first] = await runInbox(h, [reply()], 'Done.');
  await approveAll(h);
  const next = held(h, id(first))?.next;
  expect(next?.title).toBe('Next time, can Mailroom reply without asking?');
  expect(next?.options.map(({ label }) => label)).toEqual([
    'To Priya Raman',
    'To anyone I’ve emailed before',
    'To anyone',
  ]);
  await h.api.answerNext({ heldId: id(first), choice: 'people' });
  expect(held(h, id(first))?.next).toBeUndefined();

  const waiting = await runInbox(
    h,
    [reply('1', 'Again.'), reply('4', 'Hello Dana.'), archive('1')],
    'Done.',
  );
  // Priya's went out. Dana's reply and archiving still wait.
  expect(h.mail.sent.map(({ body }) => body)).toEqual([
    'Thursday works.',
    'Again.',
  ]);
  expect(waiting.map(({ action }) => action).sort()).toEqual([
    'gmail.archive',
    'gmail.reply',
  ]);

  const { rules } = await h.api.permissions({ agentId: 'inbox' });
  expect(rules).toMatchObject([
    { text: 'Reply in a thread you’re in: priya@fernhill.example' },
  ]);
  await h.api.forgetRule({ agentId: 'inbox', index: 0 });
  await runInbox(h, [reply('1', 'Third.')], 'Done.');
  expect(h.mail.sent).toHaveLength(2);
});

test('the question about next time comes once', async () => {
  await using h = await ready();
  const [first] = await runInbox(h, [reply()], 'Done.');
  await approveAll(h);
  await h.api.answerNext({ heldId: id(first), choice: 'ask' });
  const [second] = await runInbox(h, [reply('1', 'More.')], 'Done.');
  await approveAll(h);
  expect(held(h, id(second))?.next).toBeUndefined();
});

test('a rule about people never overrides deny', async () => {
  await using h = await ready();
  const [first] = await runInbox(h, [reply()], 'Done.');
  await approveAll(h);
  await h.api.answerNext({ heldId: id(first), choice: 'known' });
  await set(h, 'gmail', ['reply'], 'deny');
  await runInbox(h, [reply('1', 'Again.')], 'Done.');
  expect(h.mail.sent).toHaveLength(1);
});

test('an agent says early what it isn’t allowed to do', async () => {
  await using h = await ready();
  const [ask] = await runInbox(
    h,
    [
      {
        call: 'ask_for_access',
        args: { action: 'gmail.email_new', why: 'Contractors are new to you' },
      },
    ],
    'I’ll do the rest.',
  );
  expect(ask).toMatchObject({
    title: 'Mailroom can’t email anyone else yet',
    reason: 'Contractors are new to you',
  });
  await approveAll(h);
  // A yes lets it ask. It never lets it act alone.
  const { asks } = await h.api.agent({ agentId: 'inbox' });
  expect(asks).toContain('Email anyone else');
});

test('Main can change permissions, and more freedom always needs a yes', async () => {
  await using h = await ready();
  await set(h, 'agents', ['change_permissions'], 'allow', 'main');
  const change = (access: string, action = 'gmail.archive') => [
    { call: 'change_permission', args: { agent: 'inbox', action, access } },
  ];
  h.model.script('Main', change('deny'), 'Done.', change('allow'), 'Asked.');
  await h.api.send({ agentId: 'main', text: 'Stop Mailroom archiving' });
  await h.daemon.idle();
  expect((await h.api.agent({ agentId: 'inbox' })).denied).toContain('Archive');
  await h.api.send({ agentId: 'main', text: 'Let Mailroom archive' });
  expect(await h.pending()).toMatchObject([
    { title: 'Let Mailroom archive without asking' },
  ]);
  await approveAll(h);
  expect((await h.api.agent({ agentId: 'inbox' })).allowed).toContain(
    'Archive',
  );
});

test('Main asks before it archives an agent that stays', async () => {
  await using h = await ready();
  h.model.script(
    'Main',
    [{ call: 'archive_agent', args: { agent: 'inbox' } }],
    'Asked.',
  );
  await h.api.send({ agentId: 'main', text: 'Archive Mailroom' });
  expect(await h.pending()).toMatchObject([{ title: 'Archive Mailroom' }]);
  expect(h.api.state().agents).toHaveLength(2);
  await approveAll(h);
  await h.daemon.idle();
  expect(h.api.state().agents).toHaveLength(1);
});

test('an agent knows whether an email it writes goes out at once', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  await h.daemon.idle();
  const about = async (
    known: 'allow' | 'ask' | 'deny',
    anyone: 'allow' | 'ask' | 'deny',
  ) => {
    for (const [action, access] of [
      ['email_known', known],
      ['email_new', anyone],
    ] as const)
      await h.api.setAccess({
        agentId: 'inbox',
        connection: 'gmail',
        actions: [action],
        access,
      });
    h.model.script('Mailroom', 'OK.');
    await h.api.send({ agentId: 'inbox', text: 'Go on' });
    await h.daemon.idle();
    return h.model.turns.at(-1)?.about['send_email'];
  };
  const asks = 'Nightwatch asks the user first, so don’t ask them yourself.';
  const goes = 'It goes out right away, so be sure the user wants it sent.';
  expect(await about('ask', 'ask')).toBe(
    `Write a new email that is not a reply, ready to send. ${asks}`,
  );
  expect(await about('allow', 'allow')).toBe(
    `Write a new email that is not a reply, ready to send. ${goes}`,
  );
  expect(await about('allow', 'ask')).toBe(
    `Write a new email that is not a reply, ready to send. To someone the user has emailed before: ${goes} To anyone else: ${asks}`,
  );
  expect(await about('ask', 'deny')).toBe(
    `Write a new email that is not a reply, ready to send. To someone the user has emailed before: ${asks} To anyone else: Not allowed.`,
  );
  expect(await about('deny', 'deny')).toBe(undefined);
});
