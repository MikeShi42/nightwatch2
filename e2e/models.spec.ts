import { CutOff } from '../packages/daemon/src/models/download.ts';
import { expect, test } from './app.ts';

const shots = process.env.SCREENS;

test('a long local model name fits the composer and model lists at the minimum window size', async ({
  night,
  open,
}) => {
  const label =
    'EnterpriseReleaseCandidate2026FineTunedInstructionToolsQuantizedLocalModel';
  const openModel = night.model.open;
  night.model.open = async ref => ({ ...(await openModel(ref)), label });
  const listModels = night.model.list;
  night.model.list = async () => {
    const list = await listModels();
    const local = list.groups.find(group => group.provider === 'ollama')
      ?.models[0];
    if (!local) throw new Error('Missing local model fixture');
    local.label = label;
    return list;
  };

  const page = await open();
  await page.setViewportSize({ width: 760, height: 480 });
  await page.getByRole('button', { name: /Use a model you already/ }).click();
  const onboardingModel = page.getByRole('radio', { name: new RegExp(label) });
  await expect(onboardingModel).toBeVisible();
  expect(
    await onboardingModel.evaluate(row => row.scrollWidth - row.clientWidth),
  ).toBeLessThanOrEqual(1);

  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.script('Main', 'I’ll review the inbox.');

  const composer = page.locator('.composer');
  const model = composer.getByRole('button', { name: `${label}, on this Mac` });
  const send = composer.getByRole('button', { name: 'Send', exact: true });
  await expect(model).toBeVisible();
  await composer
    .getByRole('textbox', { name: 'Message' })
    .fill('Review the inbox.');
  const modelBox = await model.boundingBox();
  const sendBox = await send.boundingBox();
  if (!modelBox || !sendBox) throw new Error('Missing composer controls');
  expect(modelBox.x + modelBox.width).toBeLessThan(sendBox.x);
  expect(sendBox.width).toBe(32);
  if (shots)
    await composer.screenshot({ path: `${shots}/long-model-composer.png` });
  await send.click();
  await expect(page.getByText('I’ll review the inbox.')).toBeVisible();

  await model.click();
  const menu = page.getByRole('group', { name: 'Model', exact: true });
  await expect(menu.getByRole('button', { name: label })).toBeVisible();
  expect(
    await menu.evaluate(element => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);
  await menu.getByRole('button', { name: 'More in Settings' }).click();
  const settingsModel = page.getByRole('radio', { name: label, exact: true });
  await expect(settingsModel).toBeChecked();
  expect(
    await page
      .locator('.picker-model')
      .filter({ has: settingsModel })
      .evaluate(row => row.scrollWidth - row.clientWidth),
  ).toBeLessThanOrEqual(1);
});

test('download a model, and go on with setup meanwhile', async ({
  night,
  open,
}) => {
  const page = await open();
  await expect(page.getByRole('radio', { name: /Big model/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /Huge model/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Download Big model' }).click();
  const bar = page.getByRole('region', { name: 'Download' });
  await expect(bar).toContainText('0.0 of 16 GB');
  night.model.downloads.reach(4e9);
  await expect(bar).toContainText('4.0 of 16 GB');
  if (shots) await page.screenshot({ path: `${shots}/60-downloading.png` });
  await expect(
    page.getByRole('button', { name: 'Clear my inbox' }),
  ).toBeEnabled();

  night.model.downloads.fail(new CutOff());
  await expect(bar).toContainText('Big model stopped at 25%');
  await bar.getByRole('button', { name: 'Try again' }).click();
  await expect(bar).toContainText('Downloading Big model');
  night.model.downloads.finish();
  await expect(bar).toBeHidden();
  expect(night.api.state().model?.label).toBe('Big model');
});

test('a wrong Gemini key says so, a right one goes straight on', async ({
  night,
  open,
}) => {
  const page = await open();
  await page.getByRole('button', { name: /^Gemini/ }).click();
  await page.getByRole('button', { name: 'Add a key' }).click();
  const key = page.getByLabel('Your Gemini API key');
  await expect(key).toHaveAttribute('type', 'password');
  await key.fill('wrong');
  await key.press('Enter');
  await expect(page.getByRole('alert')).toContainText('didn’t accept');
  if (shots) await page.screenshot({ path: `${shots}/61-gemini.png` });
  await key.fill('good-key');
  await key.press('Enter');
  await expect(page.getByText('Hi, I’m Main.')).toBeVisible();
  expect(night.model.keys).toEqual(['good-key']);
});

test('signing in to ChatGPT finishes setup’s first step', async ({
  night,
  open,
}) => {
  const page = await open();
  await page.getByRole('button', { name: /^ChatGPT/ }).click();
  if (shots) await page.screenshot({ path: `${shots}/62-chatgpt.png` });
  const signIn = page.getByRole('button', { name: 'Sign in to ChatGPT' });
  await signIn.click();
  await expect(page.getByText('Finish signing in')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await signIn.click();
  await expect(page.getByText('Finish signing in')).toBeVisible();
  night.model.signIn.resolve();
  await expect(page.getByText('Hi, I’m Main.')).toBeVisible();
});

test('setup names the ChatGPT model it starts with and saves it', async ({
  night,
  open,
}) => {
  night.model.signedIn.add('chatgpt');
  const page = await open();
  await page.getByRole('button', { name: /^ChatGPT/ }).click();
  await expect(page.getByText('Starts with GPT-6.2 Sol.')).toBeVisible();
  await page.getByRole('button', { name: 'Use ChatGPT' }).press('Enter');
  await expect(page.getByText('Hi, I’m Main.')).toBeVisible();
  expect(night.api.state().model).toMatchObject({
    provider: 'chatgpt',
    id: 'gpt-6.2-sol',
  });
});

test('find and switch models in Settings', async ({ night, open }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  const page = await open();
  await page.getByRole('button', { name: 'Settings' }).click();
  const ollama = page.getByRole('radiogroup', { name: 'Ollama' });
  await expect(ollama.getByRole('radio', { name: 'Test model' })).toBeChecked();
  if (shots) await page.screenshot({ path: `${shots}/63-picker.png` });

  const autoStart = page.getByRole('switch', {
    name: 'Start local model servers automatically',
  });
  await expect(autoStart).toBeChecked();
  await autoStart.click();
  await expect(autoStart).not.toBeChecked();

  const search = page.getByRole('searchbox', { name: 'Search models' });
  await search.fill('nothing like this');
  await expect(page.getByText('No models match.')).toBeVisible();
  await search.fill('big');
  const big = page.getByRole('radio', { name: /Big model/ });
  await big.evaluate(radio => {
    const inspectFrame = () => {
      if ((radio as HTMLInputElement).checked)
        radio.setAttribute('data-was-checked', 'true');
      else if (radio.isConnected) requestAnimationFrame(inspectFrame);
    };
    requestAnimationFrame(inspectFrame);
  });
  await big.press('Space');
  const bar = page.getByRole('region', { name: 'Download' });
  await expect(bar).toContainText('Your agents keep using Test model');
  await expect(big).toBeFocused();
  await expect(big).not.toBeChecked();
  await expect(big).not.toHaveAttribute('data-was-checked', 'true');
  if (shots) await page.screenshot({ path: `${shots}/64-switching.png` });
  night.model.downloads.finish();
  await expect(big).toBeChecked();
  await search.fill('');

  await page.getByRole('button', { name: /Other local options/ }).click();
  await page.getByRole('button', { name: /Other server/ }).click();
  const address = page.getByLabel('The server’s address');
  await address.fill('file:///etc/passwd');
  await address.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Enter an address');
  await address.fill('127.0.0.1:8080/v1');
  await address.press('Enter');
  await expect(address).toBeHidden();
  expect(night.daemon.api.state().model?.label).toBe('Big model');
});

test('switching to a cloud model shows at once, without a flash', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  await night.api.signInToChatGpt();
  night.model.signIn.resolve();
  await night.daemon.idle();
  const page = await open();
  await page.getByRole('button', { name: 'Settings' }).click();
  const ollama = page.getByRole('button', { name: /^Ollama/ });
  await page.getByRole('button', { name: /^ChatGPT/ }).click();
  const sol = page.getByRole('radio', { name: /^GPT-6.2 Sol/ });
  await sol.waitFor();
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => {
      if (document.body.textContent.includes('Loading')) seen.push('Loading');
    }).observe(document.body, { subtree: true, childList: true });
  });
  await sol.press('Space');
  await expect(sol).toBeChecked();
  await expect(sol).toBeFocused();
  await expect(sol).toHaveCSS('outline-color', 'rgb(255, 255, 255)');
  await expect(ollama).toHaveAttribute('aria-expanded', 'true');
  await night.daemon.idle();
  expect(night.api.state().model?.provider).toBe('chatgpt');
  expect(
    await page.evaluate(() => (window as unknown as { seen: string[] }).seen),
  ).toEqual([]);
});

test('the model picker uses native radios and flat dividers', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  const page = await open();
  await page.getByRole('button', { name: 'Settings' }).click();
  const selected = page.getByRole('radio', { name: 'Test model' });
  await expect(selected).toBeChecked();
  await expect(selected).toHaveAttribute('type', 'radio');
  await expect(selected).toHaveCSS('border-top-width', '4px');

  const provider = page.getByRole('button', {
    name: /^Nightwatch/,
    expanded: false,
  });
  const providerRow = page.locator('.picker-row').filter({ has: provider });
  await expect(providerRow).toHaveCSS('border-top-width', '1px');
  await expect(providerRow).toHaveCSS('border-radius', '0px');
  await provider.hover();
  await expect(provider).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await provider.press('Enter');
  const expanded = page.getByRole('button', {
    name: /^Nightwatch/,
    expanded: true,
  });
  await expect(expanded).toBeFocused();
  await expect(expanded).toHaveCSS('outline-color', 'rgb(255, 255, 255)');
  const other = page.getByRole('radio', { name: /^Big model/ });
  await expect(other).not.toBeChecked();
  await expect(other).toHaveCSS('border-top-width', '1px');
  const modelRow = page.locator('.picker-model').filter({ has: other });
  await modelRow.getByText('Big model', { exact: true }).hover();
  await expect(modelRow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(modelRow).toHaveCSS('border-radius', '0px');

  await page.getByRole('button', { name: /^Gemini/ }).press('Enter');
  const addKey = page.getByRole('button', { name: 'Add a key' });
  await addKey.hover();
  await expect(addKey).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});
