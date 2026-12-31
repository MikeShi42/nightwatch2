import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { agentSettings, expect, openApp, test } from './app.ts';

test.beforeEach(async ({ night }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
});

test('the user gives an agent a skill and takes it away from the keyboard', async ({
  night,
  open,
}) => {
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await agentSettings(page, 'Skills');
  const panel = page.getByRole('tabpanel', { name: 'Skills' });
  await expect(
    panel.getByRole('switch', { name: 'Email triage' }),
  ).toHaveAttribute('aria-checked', 'true');
  const travel = panel.getByRole('switch', { name: 'Travel planner' });
  await expect(travel).toHaveAttribute('aria-checked', 'false');
  await travel.press('Space');
  await expect(travel).toHaveAttribute('aria-checked', 'true');
  await expect(travel).toBeFocused();
  await expect(travel).toHaveCSS('outline-color', 'rgb(255, 255, 255)');
  expect((await night.api.agent({ agentId: 'inbox' })).skills).toEqual([
    'email-triage',
    'travel-planner',
  ]);
  await travel.press('Space');
  await expect(travel).toHaveAttribute('aria-checked', 'false');

  await panel.getByRole('searchbox', { name: 'Search skills' }).fill('grocery');
  await expect(panel.getByRole('switch')).toHaveCount(1);
  await expect(
    panel.getByRole('switch', { name: 'Meal planner' }),
  ).toBeVisible();
});

test('the user writes, changes and deletes a skill', async ({
  night,
  open,
}) => {
  const page = await open();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Skills' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Skills' });
  const add = panel.getByRole('button', { name: 'New skill' });
  await add.press('Enter');
  const name = panel.getByRole('textbox', { name: 'Name' });
  await expect(name).toBeFocused();
  await name.press('Escape');
  await expect(add).toBeFocused();
  await add.press('Enter');
  await name.fill('Thank-you notes');
  await panel
    .getByRole('textbox', { name: 'When to use it' })
    .fill('Write thank-you notes.');
  await panel
    .getByRole('textbox', { name: 'Instructions' })
    .fill('Name the gift.');
  await panel.getByRole('button', { name: 'Save' }).press('Enter');
  await expect(add).toBeFocused();

  const row = panel.getByRole('button', { name: 'Thank you notes' });
  await row.press('Enter');
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect(panel).toContainText('Name the gift.');
  const edit = panel.getByRole('button', { name: 'Edit', exact: true });
  await edit.press('Enter');
  const text = panel.getByRole('textbox', { name: 'Instructions' });
  await expect(text).toBeFocused();
  await text.fill('Name the gift and how it’s used.');
  await panel.getByRole('button', { name: 'Save' }).press('Enter');
  await expect(edit).toBeFocused();
  await expect(panel).toContainText('how it’s used');
  await panel.getByRole('button', { name: 'Delete' }).click();
  await expect(row).toHaveCount(0);

  // Changing a built-in one makes a copy, and the original can come back.
  const triage = panel.getByRole('button', { name: 'Email triage' });
  await triage.click();
  await edit.click();
  await expect(panel).toContainText('Saving makes your own copy');
  await text.fill('Archive nothing.');
  await panel.getByRole('button', { name: 'Save' }).click();
  await expect(panel).toContainText('Archive nothing.');
  await panel.getByRole('button', { name: 'Use the original' }).click();
  await expect(panel).not.toContainText('Archive nothing.');
  expect(await night.api.skill({ name: 'email-triage' })).toMatchObject({
    from: 'nightwatch',
  });
});

test('the user adds a folder of skills with the Mac’s own picker', async ({
  night,
}) => {
  const folder = join(night.root, 'shelf');
  const text = '---\ndescription: Write a haiku.\n---\nFive, seven, five.\n';
  await mkdir(join(folder, 'haiku'), { recursive: true });
  await writeFile(join(folder, 'haiku', 'SKILL.md'), text);
  const app = await openApp(night.options);
  try {
    const { page } = app;
    const pick = (path: string | null) =>
      app.electron.evaluate(({ dialog }, chosen) => {
        dialog.showOpenDialog = () =>
          Promise.resolve({
            canceled: !chosen,
            filePaths: chosen ? [chosen] : [],
          });
      }, path);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Skills' }).click();
    const panel = page.getByRole('tabpanel', { name: 'Skills' });
    const add = panel.getByRole('button', { name: 'Add a folder' });
    await pick(null);
    await add.click();
    await expect(add).toBeEnabled();
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await pick(folder);
    await add.click();
    const haiku = panel.getByRole('button', { name: 'Haiku' });
    await expect(haiku).toBeVisible();
    await panel
      .getByRole('button', { name: `Stop using ${folder}` })
      .press('Enter');
    await expect(haiku).toHaveCount(0);
    await expect(add).toBeFocused();
    expect(await readFile(join(folder, 'haiku', 'SKILL.md'), 'utf8')).toBe(
      text,
    );
  } finally {
    await app.close();
  }
});

test('the user opens their skills folder and adds one by hand', async ({
  night,
}) => {
  const folder = join(night.options.home, 'skills');
  const write = (text: string) =>
    writeFile(
      join(folder, 'haiku', 'SKILL.md'),
      `---\ndescription: Write a haiku.\n---\n${text}\n`,
    );
  const app = await openApp(night.options);
  try {
    const { page } = app;
    await app.electron.evaluate(({ shell }) => {
      shell.openPath = path => Promise.resolve(`Asked for ${path}`);
    });
    const comeBack = () =>
      page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Skills' }).click();
    const panel = page.getByRole('tabpanel', { name: 'Skills' });
    await expect(panel).toContainText(folder);
    const show = panel.getByRole('button', { name: 'Open your skills folder' });
    await show.press('Enter');
    // What the Mac says when it can't open it is shown.
    await expect(panel.getByRole('alert')).toHaveText(`Asked for ${folder}`);
    await expect(show).toBeFocused();

    await mkdir(join(folder, 'haiku'), { recursive: true });
    await write('Five, seven, five.');
    const haiku = panel.getByRole('button', { name: 'Haiku' });
    await expect(haiku).toHaveCount(0);
    await comeBack();
    await haiku.click();
    await expect(panel).toContainText('Five, seven, five.');
    await write('Name a season.');
    await comeBack();
    await expect(panel).toContainText('Name a season.');
  } finally {
    await app.close();
  }
});
