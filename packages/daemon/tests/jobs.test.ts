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
    stage: 'done',
    firstRun: { error: null, said: 'Nothing new.' },
  });
});

test.for(['at setup', 'later'])(
  'a job hunt can write to someone new, and the user reads it first: Gmail %s',
  async when => {
    await using h = await startHarness();
    await h.api.chooseModel({ provider: 'ollama', id: 'test-model' });
    await h.api.chooseJob({ job: 'work' });
    const connect = async () => {
      await h.api.connect({
        account: 'gmail',
        address: 'maya@fernhill.example',
      });
      await h.until(state => state.gmail !== null);
    };
    if (when === 'at setup') await connect();
    await h.api.createFirstAgent({ details: '' });
    await h.api.finishSetup();
    if (when === 'later') {
      await connect();
      await h.api.switchConnection({
        agentId: 'job-hunt',
        connection: 'gmail',
        on: true,
      });
    }
    h.model.script(
      'Job hunt',
      [
        {
          call: 'send_email',
          args: {
            to: ['rosa@tidewell.example'],
            subject: 'Senior Product Designer',
            body: 'Hi Rosa, I redesigned checkout at Paylark.',
          },
        },
      ],
      'One note is waiting.',
    );
    await h.api.runAgent({ agentId: 'job-hunt' });
    await h.daemon.idle();
    expect(h.api.state().held).toMatchObject([
      { title: 'Email rosa@tidewell.example', needsYou: true },
    ]);
    expect(h.mail.sent).toEqual([]);
  },
);

test('a briefing before midnight is told the time, and to look at tomorrow', async () => {
  await using h = await startHarness({ start: '2026-12-28T23:00:00-08:00' });
  await h.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  await h.api.chooseJob({ job: 'briefing' });
  await h.api.connect({
    account: 'calendar',
    address: 'maya@fernhill.example',
  });
  await h.until(state => state.calendar !== null);
  await h.api.createFirstAgent({ details: '' });
  h.model.script(
    'Briefing',
    [{ call: 'activate_skill', args: { name: 'meeting-prep' } }],
    'Nothing new.',
  );
  await h.api.runAgent({ agentId: 'briefing' });
  await h.daemon.idle();
  const told = h.model
    .heard('Briefing')
    .join('\n')
    .replace(/(\\n|\s)+/g, ' ');
  expect(told).toContain('It is Monday, December 28, 2026 at 11:00 PM.');
  expect(told).toContain('or else tomorrow from 6 pm on');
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
