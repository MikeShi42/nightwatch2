import { expect, test } from './app.ts';

const shots = process.env.SCREENS;

test.beforeEach(async ({ night }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.signedIn.add('chatgpt');
});

test('change the model from the chat without leaving it', async ({
  night,
  open,
}) => {
  const page = await open();
  const composer = page.locator('.composer');
  const message = composer.getByRole('textbox', { name: 'Message' });
  await message.fill('A draft to keep');
  const trigger = composer.getByRole('button', { name: /^Model, / });
  const menu = page.getByRole('group', { name: 'Model', exact: true });

  await trigger.click();
  await expect(menu).toBeVisible();
  const local = menu.getByRole('button', { name: 'Test model' });
  await expect(local).toHaveAttribute('aria-pressed', 'true');
  await expect(local).toBeFocused();
  // Downloads and signed-out accounts are for Settings.
  await expect(menu.getByRole('button', { name: 'Big model' })).toHaveCount(0);
  await expect(menu.getByRole('button', { name: 'Gemini Helium' })).toHaveCount(
    0,
  );
  const triggerBox = await trigger.boundingBox();
  const menuBox = await menu.boundingBox();
  if (!triggerBox || !menuBox) throw new Error('Missing model controls');
  expect(menuBox.x).toBeCloseTo(triggerBox.x, 0);
  expect(menuBox.y + menuBox.height).toBeCloseTo(triggerBox.y - 6, 0);

  if (shots) await page.screenshot({ path: `${shots}/chat-model-menu.png` });

  await menu.getByRole('button', { name: 'GPT-6.2 Sol' }).click();
  await expect(menu).toBeHidden();
  await expect
    .poll(() => night.api.state().model)
    .toMatchObject({ provider: 'chatgpt', id: 'gpt-6.2-sol' });
  await expect(
    composer.getByRole('button', { name: 'Reasoning effort, Default' }),
  ).toBeVisible();
  await expect(message).toHaveValue('A draft to keep');
});

test('use the chat model menu from the keyboard', async ({ night, open }) => {
  const page = await open();
  const trigger = page
    .locator('.composer')
    .getByRole('button', { name: /^Model, / });
  const menu = page.getByRole('group', { name: 'Model', exact: true });
  const local = menu.getByRole('button', { name: 'Test model' });
  const sol = menu.getByRole('button', { name: 'GPT-6.2 Sol' });
  const more = menu.getByRole('button', { name: 'More in Settings' });

  await trigger.press('Enter');
  await expect(local).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(sol).toBeFocused();
  await page.keyboard.press('End');
  await expect(more).toBeFocused();
  await page.keyboard.press('Home');
  await expect(local).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.press('Enter');
  await expect(local).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(trigger).toBeFocused();
  await expect.poll(() => night.api.state().model?.provider).toBe('chatgpt');

  await trigger.press('Enter');
  await more.press('Enter');
  await expect(
    page.getByRole('searchbox', { name: 'Search models' }),
  ).toBeVisible();
});

test('a model that won’t open leaves the current one and says why', async ({
  night,
  open,
}) => {
  const page = await open();
  const composer = page.locator('.composer');
  night.model.unavailable = 'That model couldn’t start.';
  await composer.getByRole('button', { name: /^Model, / }).click();
  await page
    .getByRole('group', { name: 'Model', exact: true })
    .getByRole('button', { name: 'GPT-6.2 Sol' })
    .click();
  await expect(composer.getByRole('alert')).toHaveText(
    'That model couldn’t start.',
  );
  await expect(
    composer.getByRole('button', { name: /^Model, Test model/ }),
  ).toBeVisible();
});
