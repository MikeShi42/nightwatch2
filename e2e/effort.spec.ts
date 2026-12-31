import { expect, test } from './app.ts';

test('change a Splash model’s effort beside the chat model', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.others = [
    {
      provider: 'splash',
      name: 'Splash',
      note: 'Running',
      cloud: false,
      signedIn: true,
      models: [
        { id: 'qwen4', label: 'Qwen4', note: '', size: null, ready: 'yes' },
      ],
    },
  ];
  night.model.loadedEfforts = ['off', 'low', 'high'];
  await night.api.chooseModel({ provider: 'splash', id: 'qwen4' });

  const page = await open();
  await page.getByRole('button', { name: 'Reasoning effort, Default' }).click();
  await page
    .getByRole('group', { name: 'Reasoning effort' })
    .getByRole('button', { name: 'Off' })
    .click();
  await expect(
    page.getByRole('button', { name: 'Reasoning effort, Off' }),
  ).toBeVisible();
  expect(night.api.state().model?.effort).toBe('off');
});

test('change an Ollama model’s effort beside the chat model', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.loadedEfforts = ['off'];
  await night.api.chooseModel({ provider: 'ollama', id: 'test-model' });

  const page = await open();
  await page.getByRole('button', { name: 'Reasoning effort, Default' }).click();
  await page
    .getByRole('group', { name: 'Reasoning effort' })
    .getByRole('button', { name: 'Off' })
    .click();
  await expect(
    page.getByRole('button', { name: 'Reasoning effort, Off' }),
  ).toBeVisible();
  expect(night.api.state().model?.effort).toBe('off');
});

test('change Sol’s effort beside the chat model and see it in Settings', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.signedIn.add('chatgpt');
  await night.api.chooseModel({ provider: 'chatgpt', id: 'gpt-6.2-sol' });

  const page = await open();
  const trigger = page.getByRole('button', {
    name: 'Reasoning effort, Default',
  });
  await trigger.click();
  const menu = page.getByRole('group', { name: 'Reasoning effort' });
  await expect(menu).toBeVisible();
  const triggerBox = await trigger.boundingBox();
  const menuBox = await menu.boundingBox();
  if (!triggerBox || !menuBox)
    throw new Error('The effort menu must be visible.');
  expect(menuBox.x).toBeCloseTo(triggerBox.x, 0);
  expect(menuBox.y + menuBox.height).toBeCloseTo(triggerBox.y - 6, 0);

  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await trigger.click();
  await menu.getByRole('button', { name: 'High' }).click();
  await expect(
    page.getByRole('button', { name: 'Reasoning effort, High' }),
  ).toBeEnabled();
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.fill('Think this through');
  await message.press('Enter');
  await expect.poll(() => night.model.turns.at(-1)?.effort).toBe('high');

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Reasoning effort, High' }).click();
  await expect(menu.getByRole('button', { name: 'High' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const row = page.locator('.picker-effort');
  const button = await row
    .getByRole('button', { name: 'Reasoning effort, High' })
    .boundingBox();
  const bounds = await page.locator('.picker-model').first().boundingBox();
  const popup = await menu.boundingBox();
  if (!bounds || !button || !popup) throw new Error('Missing effort controls');
  const right = button.x + button.width;
  expect(right).toBeCloseTo(bounds.x + bounds.width, 0);
  expect(popup.x + popup.width).toBeCloseTo(right, 0);
  expect(
    Math.min(
      Math.abs(popup.y - button.y - button.height),
      Math.abs(button.y - popup.y - popup.height),
    ),
  ).toBeCloseTo(6, 0);
});
