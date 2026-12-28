import { startHarness } from '@nightwatch/testkit';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

test('after a first run that worked, every night follows', async () => {
  await using h = await startHarness();
  expect(h.api.state().setup.stage).toBe('model');
  await h.setUpInbox();
  expect(h.api.state().setup.stage).toBe('agent');
  h.model.script(
    'Inbox',
    [{ call: 'list_new_email' }],
    [{ call: 'read_email', args: { ids: ['1'] } }],
    'Done.',
  );
  await h.api.runAgent({ agentId: 'inbox' });
  await h.until(s => s.runs[0]?.total === 3);
  await h.daemon.idle();
  // It was going to run every night anyway, so nobody is asked again.
  expect(h.system.atLogin).toBe(true);
  expect(h.api.state().setup).toEqual({
    stage: 'done',
    job: { id: 'inbox', text: 'Clear my inbox' },
    agentId: 'inbox',
    details: '',
    choice: 'run',
    firstRun: { emails: 3, error: null, said: 'Done.' },
  });
});

test('stopping the first run goes back to the offer', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  const paused = h.model.pause();
  await h.api.runAgent({ agentId: 'inbox' });
  await paused.reached;
  const stopped = h.api.stop({ agentId: 'inbox' });
  paused.open();
  await stopped;
  await h.daemon.idle();
  expect(h.api.state().setup.stage).toBe('agent');
});

test('reset clears agents and keeps Gmail', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  await h.api.send({ agentId: 'main', text: 'Hello' });
  await h.daemon.idle();
  await h.api.resetSetup();
  const state = h.api.state();
  expect(state.setup.stage).toBe('model');
  expect(state.agents).toEqual([]);
  expect(state.gmail?.address).toBe('maya@fernhill.example');
  await h.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  expect((await h.api.conversation({ agentId: 'main' })).entries).toEqual([]);
});

test('it starts at login once there is a night to run', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  expect(h.system.atLogin).toBe(false);
  await h.api.finishSetup();
  expect(h.system.atLogin).toBe(true);
  await h.api.updateSettings({ startAtLogin: false });
  expect(h.system.atLogin).toBe(false);
});

test('chat is remembered after a restart', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  h.model.script('Main', 'Hello Maya.');
  await h.api.send({ agentId: 'main', text: 'Hi' });
  await h.daemon.idle();
  await h.restart();
  expect((await h.api.conversation({ agentId: 'main' })).entries).toMatchObject(
    [
      { kind: 'user', text: 'Hi' },
      { kind: 'agent', text: 'Hello Maya.' },
    ],
  );
});

test('a hand edit to instructions applies to the next message', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  await writeFile(
    join(h.root, 'home/agents/main/instructions.md'),
    'Speak like a pirate.',
  );
  await h.api.send({ agentId: 'main', text: 'Hi' });
  await h.daemon.idle();
  expect(h.model.turns.at(-1)?.system).toContain('Speak like a pirate.');
});

test('Main can’t rewrite another agent without a yes', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  h.model.script(
    'Main',
    [
      {
        call: 'edit_instructions',
        args: { agent: 'inbox', instructions: 'Answer nobody.' },
      },
    ],
    'Asked.',
  );
  await h.api.send({ agentId: 'main', text: 'Change Inbox' });
  const [held] = await h.pending();
  const file = join(h.root, 'home/agents/inbox/instructions.md');
  expect(await readFile(file, 'utf8')).not.toContain('Answer nobody.');
  await h.api.approve({
    heldId: held?.id ?? '',
    include: ['inbox'],
    edits: {},
  });
  expect(await readFile(file, 'utf8')).toBe('Answer nobody.\n');
});

test('the agent can be set up before Gmail, and says what it needs', async () => {
  await using h = await startHarness();
  await h.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  await h.api.chooseJob({ job: 'inbox' });
  await h.api.createFirstAgent({ details: '' });
  expect(h.api.state().setup.stage).toBe('agent');
  await expect(h.api.runAgent({ agentId: 'inbox' })).rejects.toThrow(
    'Connect Gmail',
  );
});

test('Main’s list stands alone, without chatter after it', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  h.model.script(
    'Main',
    [{ call: 'publish_list', args: { summary: 'All quiet.', needs_you: [] } }],
    'I have published it.',
  );
  await h.api.send({ agentId: 'main', text: 'What needs me?' });
  await h.daemon.idle();
  const { entries } = await h.api.conversation({ agentId: 'main' });
  expect(entries.map(entry => entry.kind)).toEqual(['user', 'list']);
});

test('a first run that failed says why, and can be tried again', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  h.mail.offline = true;
  h.model.script('Inbox', [{ call: 'list_new_email' }], 'No luck.');
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  expect(h.api.state().setup).toMatchObject({
    stage: 'agent',
    firstRun: { error: 'Gmail didn’t answer.' },
  });
  h.mail.offline = false;
  h.model.script('Inbox', [{ call: 'list_new_email' }], 'Done.');
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  expect(h.api.state().setup).toMatchObject({
    stage: 'done',
    firstRun: { emails: 3, error: null },
  });
});

test('what is connected along the way is for the new agent', async () => {
  await using h = await startHarness();
  await h.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  await h.api.chooseJob({ job: 'money' });
  await h.connectCalendar();
  await h.api.createFirstAgent({ details: '', also: ['calendar', 'nothing'] });
  const { connections } = await h.api.permissions({ agentId: 'money' });
  expect(connections.find(({ id }) => id === 'calendar')?.on).toBe(true);
  expect(connections.some(({ id }) => id === 'nothing')).toBe(false);
});

test('Main knows what was said while setting up', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  await h.api.send({ agentId: 'main', text: 'Something’s off with it' });
  await h.daemon.idle();
  expect(h.model.turns.at(-1)?.system).toContain(
    'they picked “Clear my inbox”, and you set up Inbox',
  );
});

test('closed during the first run, it can be started again', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  const paused = h.model.pause();
  await h.api.runAgent({ agentId: 'inbox' });
  await paused.reached;
  const restarted = h.restart();
  paused.open();
  await restarted;
  expect(h.api.state().setup).toMatchObject({ stage: 'agent', choice: null });
});

const steps = (schedule: string) =>
  (JSON.parse(schedule) as { runs: { steps: string }[] }).runs[0]?.steps;

test('a setup from before is finished, and its steps are brought up to date', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  h.model.script(
    'Inbox',
    [{ call: 'list_new_email' }],
    [{ call: 'read_email', args: { ids: ['1'] } }],
    'One needs you.',
  );
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  // What an earlier version left behind.
  const file = join(h.root, 'home/agents/inbox/schedule.json');
  const now = await readFile(file, 'utf8');
  const before = now
    .replace(/5\. For an email.*?\\n6\. /, '5. ')
    .replace('\\n7. ', '\\n6. ');
  expect(before).not.toContain('tell_user');
  await writeFile(file, before);
  using db = new DatabaseSync(join(h.data, 'nightwatch.sqlite'));
  db.exec(`UPDATE facts SET value = '"check"' WHERE key = 'stage';
    DELETE FROM facts WHERE key IN ('choice', 'firstRun', 'details')`);
  await h.restart();
  expect(h.api.state().setup).toMatchObject({
    stage: 'done',
    choice: 'run',
    firstRun: { emails: 3, error: null, said: 'One needs you.' },
  });
  expect(steps(await readFile(file, 'utf8'))).toBe(steps(now));
  // Steps the user changed are theirs.
  const mine = before.replace('Go through the new email', 'Look at the email');
  await writeFile(file, mine);
  await h.restart();
  expect(await readFile(file, 'utf8')).toBe(mine);
});

test('looking at something is not a change', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  await h.daemon.idle();
  let changes = 0;
  h.daemon.subscribe(() => (changes += 1));
  // Screens look again after every change, so this would never end.
  await h.api.agent({ agentId: 'inbox' });
  await h.api.permissions({ agentId: 'inbox' });
  await h.api.conversation({ agentId: 'inbox' });
  await h.api.email({ id: '1' });
  await h.api.whoUses();
  await h.api.models();
  await h.daemon.idle();
  expect(changes).toBe(0);
  await h.api.setInstructions({ agentId: 'inbox', text: 'Be brief.' });
  await h.daemon.idle();
  expect(changes).toBeGreaterThan(0);
});
