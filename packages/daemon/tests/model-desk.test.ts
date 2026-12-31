import { startHarness, type Harness } from '@nightwatch/testkit';
import { CutOff } from '../src/models/download.ts';
import { expect, test } from 'vitest';

const big = { provider: 'nightwatch', id: 'big-model' } as const;
const small = { provider: 'ollama', id: 'test-model' } as const;
const downloaded = (h: Harness) => h.until(state => state.download === null);

test('starting local model servers automatically defaults on and can be turned off', async () => {
  await using h = await startHarness();
  expect(h.api.state().settings.autoStartModelServer).toBe(true);
  await h.api.updateSettings({ autoStartModelServer: false });
  await h.restart();
  expect(h.api.state().settings.autoStartModelServer).toBe(false);
});

test('setup goes on while the first model downloads, and work waits for it', async () => {
  await using h = await startHarness();
  await h.api.chooseModel(big);
  h.model.downloads.reach(4e9);
  await h.api.chooseJob({ job: 'inbox' });
  await h.api.connect({ account: 'gmail', address: 'maya@fernhill.example' });
  await h.until(state => state.gmail !== null);
  await h.api.createFirstAgent({ details: '' });
  expect(h.api.state()).toMatchObject({
    setup: { stage: 'agent' },
    model: { label: 'Big model' },
    download: { done: 4e9, total: 16e9, problem: null },
  });
  await expect(h.api.runAgent({ agentId: 'inbox' })).rejects.toThrow(
    'Big model is still downloading.',
  );
  // Waiting is normal, so it isn't reported as something wrong.
  expect(h.api.state().problems).toEqual([]);

  h.model.downloads.finish();
  await downloaded(h);
  h.model.script('Mailroom', 'Nothing new.');
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  expect(h.api.state().setup.firstRun?.error).toBeNull();
});

test('agents keep the model they have until a new one is here', async () => {
  await using h = await startHarness();
  await h.api.chooseModel(small);
  await h.api.chooseModel(big);
  h.model.script('Main', 'Hello.');
  await h.api.send({ agentId: 'main', text: 'Hi' });
  expect(h.api.state().model).toMatchObject({ label: 'Test model' });
  h.model.downloads.finish();
  await downloaded(h);
  await h.daemon.idle();
  expect(h.api.state().model).toMatchObject({ ...big, label: 'Big model' });
});

test('a lost connection is tried again, a quit carries on', async () => {
  await using h = await startHarness();
  await h.api.chooseModel(big);
  h.model.downloads.reach(4e9);
  h.model.downloads.fail(new CutOff());
  await h.until(state => state.download?.problem !== null);
  expect(h.api.state().download).toMatchObject({ done: 4e9 });
  h.clock.advance(6 * 60_000);
  await h.until(state => state.download?.problem === null);
  expect(h.model.downloads.tries).toBe(2);

  await h.restart();
  expect(h.model.downloads.tries).toBe(3);
  h.model.downloads.finish();
  await downloaded(h);
  await h.daemon.idle();
  expect(h.api.state().model).toMatchObject(big);
});

test('a full disk waits for the user instead of trying all night', async () => {
  await using h = await startHarness();
  await h.api.chooseModel(big);
  h.model.downloads.fail(new Error('There isn’t enough room on this Mac.'));
  await h.until(state => state.download?.problem !== null);
  h.clock.advance(60 * 60_000);
  await h.daemon.idle();
  expect(h.model.downloads.tries).toBe(1);
  // Choosing it again is how the user says to try again.
  await h.api.chooseModel(big);
  expect(h.model.downloads.tries).toBe(2);
});

test('cancelling the only model asks the first question again, and keeps the place', async () => {
  await using h = await startHarness();
  await h.api.chooseModel(big);
  await h.api.chooseJob({ job: 'inbox' });
  await h.api.cancelDownload();
  expect(h.api.state()).toMatchObject({
    setup: { stage: 'model' },
    model: null,
    download: null,
  });
  await h.api.chooseModel(small);
  expect(h.api.state().setup.stage).toBe('connect');
});

test('a model that can’t fit is refused', async () => {
  await using h = await startHarness();
  await expect(
    h.api.chooseModel({ provider: 'nightwatch', id: 'huge-model' }),
  ).rejects.toThrow('won’t fit');
  expect(h.api.state().setup.stage).toBe('model');
});

test('signing in to ChatGPT happens in the browser and can be given up', async () => {
  await using h = await startHarness();
  await h.api.signInToChatGpt();
  expect(h.api.state().signingIn).toBe(true);
  await h.api.cancelSignIn();
  await h.until(state => !state.signingIn);
  expect(h.api.state().problems).toEqual([]);
  await h.api.signInToChatGpt();
  h.model.signIn.resolve();
  await h.until(state => !state.signingIn);
  // Signing in was the choice, so setup moves on by itself.
  expect(h.api.state()).toMatchObject({
    setup: { stage: 'job' },
    model: { provider: 'chatgpt', id: 'gpt-6.2-sol' },
  });
  await expect(h.api.signOutOfModel({ provider: 'chatgpt' })).rejects.toThrow(
    'Pick another model first',
  );
});

test('signing in reloads a ChatGPT model already selected in Settings', async () => {
  await using h = await startHarness();
  const ref = {
    provider: 'chatgpt',
    id: 'gpt-6.2-sol',
    effort: 'low',
  } as const;
  await h.api.chooseModel(ref);
  h.model.unavailable = 'Sign in to ChatGPT again.';
  await h.restart();
  await h.until(state => state.problems.some(({ id }) => id === 'model'));

  h.model.unavailable = null;
  await h.api.signInToChatGpt();
  h.model.signIn.resolve();
  await h.daemon.idle();
  expect(h.api.state().problems).toEqual([]);
  expect(h.api.state().model).toMatchObject(ref);
});

test('ChatGPT effort changes reach the same model on the next turn', async () => {
  await using h = await startHarness();
  const sol = { provider: 'chatgpt', id: 'gpt-6.2-sol' } as const;
  await h.api.chooseModel({ ...sol, effort: 'low' });
  await h.api.send({ agentId: 'main', text: 'Hi' });
  await h.daemon.idle();
  expect(h.model.turns.at(-1)?.effort).toBe('low');

  await h.api.chooseModel({ ...sol, effort: 'high' });
  await h.api.send({ agentId: 'main', text: 'Think harder' });
  await h.daemon.idle();
  expect(h.api.state().model).toMatchObject({ ...sol, effort: 'high' });
  expect(h.model.turns.at(-1)?.effort).toBe('high');
});

test('effort levels a local model has once loaded are offered, also after a restart', async () => {
  await using h = await startHarness();
  const qwen = { provider: 'splash', id: 'qwen4' } as const;
  h.model.others = [
    {
      provider: 'splash',
      name: 'Splash',
      note: 'Not running',
      cloud: false,
      signedIn: true,
      models: [
        { id: 'qwen4', label: 'Qwen4', note: '', size: null, ready: 'yes' },
      ],
    },
  ];
  h.model.loadedEfforts = ['off', 'low', 'high'];
  const efforts = async () =>
    (await h.api.models()).groups
      .find(({ provider }) => provider === 'splash')
      ?.models.at(0)?.efforts;
  expect(await efforts()).toBeUndefined();
  await h.api.chooseModel(qwen);
  expect(await efforts()).toEqual(['off', 'low', 'high']);

  await h.restart();
  expect(await efforts()).toEqual(['off', 'low', 'high']);
  await h.api.chooseModel({ ...qwen, effort: 'high' });
  expect(h.api.state().model).toMatchObject({ ...qwen, effort: 'high' });
  await expect(h.api.chooseModel({ ...qwen, effort: 'max' })).rejects.toThrow(
    'That effort level isn’t available',
  );
});

test('a Gemini key never shows up in what the app or files hold', async () => {
  await using h = await startHarness();
  await h.api.addGeminiKey({ key: 'good-secret-key' });
  await h.api.chooseModel({
    provider: 'gemini',
    id: 'gemini-helium',
  });
  const everything = JSON.stringify([h.api.state(), await h.api.models()]);
  expect(everything).not.toContain('good-secret-key');
});

test('starting over keeps a finished download', async () => {
  await using h = await startHarness();
  await h.api.chooseModel(big);
  h.model.downloads.finish();
  await downloaded(h);
  await h.api.resetSetup();
  expect(h.api.state()).toMatchObject({
    setup: { stage: 'model' },
    model: null,
  });
  await h.api.chooseModel(big);
  expect(h.model.downloads.tries).toBe(1);
});
