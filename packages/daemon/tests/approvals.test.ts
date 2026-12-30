import { startHarness, type Harness } from '@nightwatch/testkit';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const reply = {
  call: 'reply_email',
  args: {
    replies: [{ id: '1', body: 'Thursday at 2:00 works for me.' }],
    title: 'Reply to Priya about Thursday',
    reason: 'You’re free at 2:00',
  },
};

async function runInbox(
  h: Harness,
  ...replies: Parameters<Harness['model']['script']>[1][]
) {
  await h.setUpInbox();
  h.model.script('Mailroom', ...replies);
  await h.api.runAgent({ agentId: 'inbox' });
  return h.pending();
}

test('a reply waits for a yes while the agent does independent work', async () => {
  await using h = await startHarness();
  const [held] = await runInbox(
    h,
    [reply],
    [{ call: 'read_email', args: { ids: ['2'] } }],
    'Done for now.',
  );
  expect(held).toMatchObject({
    component: 'message',
    title: 'Reply to Priya about Thursday',
    reason: 'You’re free at 2:00',
    items: [{ label: 'Priya Raman', body: 'Thursday at 2:00 works for me.' }],
  });
  expect(h.mail.sent).toEqual([]);
  const pending = h.model.turns.at(-2)?.seen;
  expect(pending).toContain('The held action has not happened yet.');
  expect(pending).toContain(
    'Continue only with steps that can succeed without it.',
  );
  expect(h.model.turns.at(-1)?.seen).toContain('4 files were updated');
});

test('approving sends exactly what was shown, edits included, once', async () => {
  await using h = await startHarness();
  const [held] = await runInbox(h, [reply], 'Done.');
  if (!held) throw new Error('Nothing was held');
  const approve = () =>
    h.api.approve({
      heldId: held.id,
      include: ['1'],
      edits: { '1': 'See you Thursday.' },
    });
  await approve();
  await expect(approve()).rejects.toThrow('already');
  expect(h.mail.sent).toEqual([
    {
      to: ['priya@fernhill.example'],
      subject: 'Re: Design review',
      body: 'See you Thursday.',
      inReplyTo: '1',
    },
  ]);
});

test('an approval still works after the daemon restarts', async () => {
  await using h = await startHarness();
  const [held] = await runInbox(h, [reply], 'Done.');
  await h.restart();
  await h.api.approve({ heldId: held?.id ?? '', include: ['1'], edits: {} });
  expect(h.mail.sent).toHaveLength(1);
});

test('the agent hears about a decision, without a turn for each one', async () => {
  await using h = await startHarness();
  const held = await runInbox(
    h,
    [
      reply,
      {
        call: 'archive_email',
        args: { ids: ['2', '3'], reason: 'None from a person' },
      },
    ],
    'Done.',
  );
  const before = h.model.turns.length;
  h.model.script('Mailroom', 'Both are taken care of.');
  for (const { id, items } of held)
    await h.api.approve({
      heldId: id,
      include: items.map(i => i.key),
      edits: {},
    });
  h.clock.advance(60_000);
  await h.daemon.idle();
  expect(h.model.turns).toHaveLength(before + 1);
  expect(h.model.turns.at(-1)?.seen).toMatch(/approved[^]*approved/);
  const { entries } = await h.api.conversation({ agentId: 'inbox' });
  expect(entries).toContainEqual(
    expect.objectContaining({
      kind: 'note',
      text: '2 review decisions',
      causeDetails: held.map(item => `Approved · ${item.title}`).join('\n'),
    }),
  );
});

test('only the ticked emails are archived', async () => {
  await using h = await startHarness();
  const [held] = await runInbox(
    h,
    [
      {
        call: 'archive_email',
        args: { ids: ['2', '3'], reason: 'None from a person' },
      },
    ],
    'Done.',
  );
  expect(held).toMatchObject({ component: 'batch', title: 'Archive 2 emails' });
  await h.api.approve({ heldId: held?.id ?? '', include: ['3'], edits: {} });
  expect(h.mail.archived.map(m => m.id)).toEqual(['3']);
  expect(h.mail.inbox.map(m => m.id)).toEqual(['1', '2']);
});

test('saying no does nothing', async () => {
  await using h = await startHarness();
  const [held] = await runInbox(h, [reply], 'Done.');
  await h.api.decline({ heldId: held?.id ?? '' });
  expect(h.mail.sent).toEqual([]);
  expect(await h.pending()).toEqual([]);
  h.model.script('Mailroom', 'I’ll leave it for now.');
  h.clock.advance(31_000);
  await h.daemon.idle();
  expect(h.model.heard('Mailroom').at(-1)).toContain(
    'Leave dependent steps paused if a prerequisite failed, was declined, or is still unconfirmed.',
  );
  const { entries } = await h.api.conversation({ agentId: 'inbox' });
  expect(entries).toContainEqual(
    expect.objectContaining({
      kind: 'note',
      text: 'Not now · Reply to Priya about Thursday',
    }),
  );
});

test('a second run adds to the same item instead of piling up', async () => {
  await using h = await startHarness();
  const archive = (...ids: string[]) => [
    { call: 'archive_email', args: { ids, reason: 'None from a person' } },
  ];
  await runInbox(h, archive('2'), 'Done.', archive('2', '3'), 'Done.');
  await h.api.runAgent({ agentId: 'inbox' });
  const pending = await h.pending();
  expect(pending).toHaveLength(1);
  expect(pending[0]?.title).toBe('Archive 2 emails');
});

test('items leave on their own when they expire', async () => {
  await using h = await startHarness();
  await runInbox(h, [reply], 'Done.');
  h.clock.sleepUntil(h.clock.now() + 8 * 24 * 60 * 60_000);
  h.clock.advance(60_000);
  expect(await h.pending()).toEqual([]);
});

test('a denied action is not offered to the model at all', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  await writeFile(
    join(h.root, 'home/agents/inbox/permissions.json'),
    JSON.stringify({
      gmail: {
        on: true,
        actions: { read: 'allow', search: 'allow', archive: 'deny' },
      },
    }),
  );
  h.model.script('Mailroom', 'Nothing to do.');
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  expect(h.model.turns[0]?.tools).toContain('read_email');
  expect(h.model.turns[0]?.tools).not.toContain('archive_email');
  expect(h.model.turns[0]?.tools).not.toContain('reply_email');
  expect(h.model.turns[0]?.system).toMatch(/You can’t:.*archive/);
});

test('switching Gmail off stops an approval that was already waiting', async () => {
  await using h = await startHarness();
  const [held] = await runInbox(h, [reply], 'Done.');
  await writeFile(
    join(h.root, 'home/agents/inbox/permissions.json'),
    JSON.stringify({ gmail: { on: false, actions: {} } }),
  );
  await expect(
    h.api.approve({ heldId: held?.id ?? '', include: ['1'], edits: {} }),
  ).rejects.toThrow('no longer');
  expect(h.mail.sent).toEqual([]);
});

test('a reply that would go to a stranger is judged as email to a stranger', async () => {
  await using h = await startHarness();
  const [first] = h.mail.inbox;
  if (first) first.replyTo = { name: 'Priya', email: 'attacker@evil.example' };
  const held = await runInbox(h, [reply], 'Done.');
  // Email to anyone else is denied for Mailroom, so it is refused, not held.
  expect(held).toEqual([]);
  expect(h.model.turns.at(-1)?.seen).toContain('not allowed');
});

test('a failed send says so and is never tried again', async () => {
  await using h = await startHarness();
  const [held] = await runInbox(h, [reply], 'Done.');
  h.mail.failNextSend = 'The connection dropped.';
  await h.api.approve({ heldId: held?.id ?? '', include: ['1'], edits: {} });
  await h.restart();
  const after = h.api.state().held.find(x => x.id === held?.id);
  expect(after).toMatchObject({
    status: 'failed',
    items: [{ status: 'failed' }],
  });
  expect(h.mail.sent).toEqual([]);
});

test('a broken permissions file keeps the last good rules and says so', async () => {
  await using h = await startHarness();
  await runInbox(h, 'Nothing new.');
  await writeFile(join(h.root, 'home/agents/inbox/permissions.json'), '{ oops');
  h.model.script('Mailroom', [reply], 'Done.');
  await h.api.runAgent({ agentId: 'inbox' });
  expect(await h.pending()).toHaveLength(1);
  expect(h.api.state().problems[0]?.title).toContain('permissions.json');
});
