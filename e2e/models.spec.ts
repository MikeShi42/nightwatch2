import { CutOff } from '../packages/daemon/src/models/download.ts';
import { expect, test } from './app.ts';

const shots = process.env.SCREENS;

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

test('find and switch models in Settings', async ({ night, open }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  const page = await open();
  await page.getByRole('button', { name: 'Settings' }).click();
  const ollama = page.getByRole('radiogroup', { name: 'Ollama' });
  await expect(ollama.getByRole('radio', { name: 'Test model' })).toBeChecked();
  if (shots) await page.screenshot({ path: `${shots}/63-picker.png` });

  const search = page.getByRole('searchbox', { name: 'Search models' });
  await search.fill('nothing like this');
  await expect(page.getByText('No models match.')).toBeVisible();
  await search.fill('big');
  await page.getByRole('radio', { name: /Big model/ }).click();
  const bar = page.getByRole('region', { name: 'Download' });
  await expect(bar).toContainText('Your agents keep using Test model');
  if (shots) await page.screenshot({ path: `${shots}/64-switching.png` });
  night.model.downloads.finish();
  await expect(page.getByRole('radio', { name: /Big model/ })).toBeChecked();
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
  await sol.click();
  await expect(sol).toBeChecked();
  await night.daemon.idle();
  expect(night.api.state().model?.provider).toBe('chatgpt');
  expect(
    await page.evaluate(() => (window as unknown as { seen: string[] }).seen),
  ).toEqual([]);
});
