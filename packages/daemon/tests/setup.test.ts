import { startHarness } from '@nightwatch/testkit';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

test('the first run ends with results to check', async () => {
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
  expect(h.api.state().setup).toEqual({
    stage: 'check',
    job: { id: 'inbox', text: 'Clear my inbox' },
    agentId: 'inbox',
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
  await h.api.finishSetup({ outcome: 'nightly' });
  expect(h.system.atLogin).toBe(true);
  await h.api.updateSchedulingSettings({ startAtLogin: false });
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
