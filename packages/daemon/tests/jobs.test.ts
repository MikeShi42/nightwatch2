import { jobs } from '@nightwatch/shared';
import { startHarness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';

test.for(jobs)('“$title” makes an agent that runs', async job => {
  await using h = await startHarness();
  await h.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  await h.api.chooseJob({ job: job.id });
  for (const account of Object.keys(job.accounts) as ('gmail' | 'calendar')[]) {
    await h.api.connect({ account, address: 'maya@fernhill.example' });
    await h.until(state => state[account] !== null);
  }
  await h.api.createFirstAgent({ details: 'Maya, in Oakland' });
  const { agentId } = h.api.state().setup;
  const agent = await h.api.agent({ agentId: agentId ?? '' });
  expect(agent.instructions).toContain('Maya, in Oakland');
  expect(agent.runs).toBe('Overnight, before 6 am');
  // Whatever it is for, nothing leaves the Mac without a yes.
  for (const sends of ['Submit a form', 'Email people you’ve emailed before'])
    expect(agent.allowed).not.toContain(sends);
  h.model.script(agent.name, 'Nothing new.');
  await h.api.runAgent({ agentId: agent.id });
  await h.daemon.idle();
  expect(h.api.state().setup).toMatchObject({
    stage: 'check',
    firstRun: { error: null, said: 'Nothing new.' },
  });
});

test('the user’s own words become an agent', async () => {
  await using h = await startHarness();
  await h.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  await h.api.chooseJob({ text: 'watch for new job openings at the zoo' });
  // Changed their mind.
  await h.api.chooseJob({ text: 'remind me to water the plants' });
  await h.api.createFirstAgent({ details: '' });
  const { agentId } = h.api.state().setup;
  expect(await h.api.agent({ agentId: agentId ?? '' })).toMatchObject({
    name: 'Remind me to water the plan…',
    instructions: 'remind me to water the plants',
    runs: 'Overnight, before 6 am',
  });
});

test('a sign-in can be given up on, and an account disconnected', async () => {
  await using h = await startHarness();
  h.options.gmail.signIn = (_address, signal) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        reject(new Error('stopped'));
      });
    });
  await h.api.connect({ account: 'gmail', address: 'maya@fernhill.example' });
  expect(h.api.state().connecting).toBe('gmail');
  await h.api.cancelConnect();
  await h.until(state => state.connecting === null);
  expect(h.api.state()).toMatchObject({ gmail: null, problems: [] });

  await h.connectCalendar();
  await h.api.disconnect({ account: 'calendar' });
  expect(h.api.state().calendar).toBe(null);
});
