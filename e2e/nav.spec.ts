import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, openApp, test } from './app.ts';

test.beforeEach(async ({ night }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
});

test('Command-B toggles the sidebar without moving focus from chat', async ({
  open,
}) => {
  const page = await open();
  const nav = page.getByRole('navigation', { name: 'Agents' });
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.press('b');
  await expect(message).toHaveValue('b');
  await expect(nav).toBeVisible();

  await page.keyboard.press('Meta+b');
  await expect(nav).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Show sidebar' }),
  ).toBeVisible();
  await expect(message).toBeFocused();

  await page.keyboard.press('Meta+b');
  await expect(nav).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Hide sidebar' })).toBeVisible();
  await expect(message).toBeFocused();
  await expect(message).toHaveValue('b');
});

test('switches modes with the same agent button and reveals lines on hover and focus', async ({
  night,
  open,
}) => {
  const page = await open();
  const nav = page.getByRole('navigation', { name: 'Agents' });
  const agent = nav.getByRole('button', { name: 'Mailroom' });
  const lines = agent.locator('.constellation-lines');
  await expect(nav).toHaveAttribute('data-mode', 'list');
  const original = await agent.elementHandle();
  const changes = night.api.state().changes;
  await nav.getByRole('button', { name: 'Show constellations' }).click();
  await expect(nav).toHaveAttribute('data-mode', 'constellations');
  await expect(nav).toHaveAttribute('data-moving', 'false');
  expect(await original.evaluate(button => button.isConnected)).toBe(true);
  expect(night.api.state().changes).toEqual(changes);
  await expect(lines).toHaveCSS('opacity', '0');
  await agent.hover();
  await expect(lines).toHaveCSS('opacity', '0.6');
  await page.mouse.move(300, 200);
  await expect(lines).toHaveCSS('opacity', '0');
  await agent.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(agent).toBeFocused();
  await expect(lines).toHaveCSS('opacity', '0.6');
  await page.keyboard.press('Enter');
  await expect(agent).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('button', { name: 'Show list' }).click();
  await expect(nav).toHaveAttribute('data-mode', 'list');
});

test('marks only windows that an eval opened', async ({ night, open }) => {
  const app = await openApp(night.options, { NIGHTWATCH_EVAL: 'job/inbox' });
  try {
    const nav = app.page.getByRole('navigation', { name: 'Agents' });
    await expect(nav.getByText('Eval', { exact: true })).toBeVisible();
    await expect(app.page.getByRole('note')).toContainText('Eval: job/inbox');
    if (process.env.SCREENS)
      await app.page.screenshot({ path: `${process.env.SCREENS}/eval.png` });
    await nav.getByRole('button', { name: 'Show constellations' }).click();
    await expect(nav).toHaveAttribute('data-moving', 'false');
    await expect(nav.getByText('Eval', { exact: true })).toBeVisible();
    if (process.env.SCREENS)
      await app.page.screenshot({
        path: `${process.env.SCREENS}/eval-sky.png`,
      });
  } finally {
    await app.close();
  }
  const page = await open();
  const nav = page.getByRole('navigation', { name: 'Agents' });
  await expect(nav.getByRole('button', { name: 'Nightwatch' })).toBeVisible();
  await expect(nav.getByText('Eval', { exact: true })).toHaveCount(0);
});

test('remembers the mode after closing and reopening the window', async ({
  night,
  open,
}) => {
  const app = await openApp(night.options);
  try {
    await app.page.getByRole('button', { name: 'Show constellations' }).click();
    await expect(app.page.getByRole('navigation')).toHaveAttribute(
      'data-mode',
      'constellations',
    );
  } finally {
    await app.close();
  }
  await night.restart();
  const page = await open();
  await expect(page.getByRole('navigation')).toHaveAttribute(
    'data-mode',
    'constellations',
  );
});

test('starts from settings edited on disk', async ({ night, open }) => {
  const path = join(night.options.home, 'settings.json');
  const settings = JSON.parse(await readFile(path, 'utf8')) as object;
  await writeFile(
    path,
    JSON.stringify({ ...settings, appearance: { nav: 'constellations' } }),
  );
  await night.restart();
  const page = await open();
  await expect(page.getByRole('navigation')).toHaveAttribute(
    'data-mode',
    'constellations',
  );
});

for (const mode of ['list', 'constellations'] as const) {
  test(`scrolls 30 agents with Main and the footer fixed in ${mode}`, async ({
    night,
    open,
  }) => {
    for (let i = 1; i <= 29; i++) {
      await night.api.createAgent({
        job: `Watch item ${String(i).padStart(2, '0')}`,
      });
    }
    const page = await open();
    await page.setViewportSize({ width: 1000, height: 520 });
    const nav = page.getByRole('navigation');
    if (mode === 'constellations') {
      await nav.getByRole('button', { name: 'Show constellations' }).click();
    }
    await expect(nav).toHaveAttribute('data-mode', mode);
    await expect(nav).toHaveAttribute('data-moving', 'false');
    const main = nav.getByRole('button', { name: 'Main' });
    const footer = nav.getByRole('button', { name: 'Settings' });
    const last = nav.getByRole('button', { name: 'Watch item 29' });
    const scroll = nav.locator('.agent-scroll');
    const positions = [await main.boundingBox(), await footer.boundingBox()];
    await expect(last).not.toBeInViewport();
    await scroll.hover();
    await page.mouse.wheel(0, 1051);
    await expect(last).toBeInViewport();
    if (mode === 'constellations')
      await expect.poll(() => scroll.evaluate(el => el.scrollTop % 3)).toBe(0);
    expect([await main.boundingBox(), await footer.boundingBox()]).toEqual(
      positions,
    );
  });
}

test('switches instantly with reduced motion', async ({ open }) => {
  const page = await open();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const nav = page.getByRole('navigation');
  await nav.getByRole('button', { name: 'Show constellations' }).click();
  await expect(nav).toHaveAttribute('data-mode', 'constellations');
  await expect(nav).toHaveAttribute('data-moving', 'false');
  await expect(nav.getByRole('button', { name: 'Mailroom' })).toHaveCSS(
    'transition-duration',
    '0s',
  );
});
