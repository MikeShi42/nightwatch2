import { tasksServer } from '@nightwatch/testkit';
import { agentSettings, expect, test } from './app.ts';

const shots = process.env.SCREENS;

test('a long account address fits at the minimum window size', async ({
  night,
  open,
}) => {
  const address =
    'quarterlyreportingoperationsnotificationsadministrator@internationalcompliancemonitoringservicesdepartment.example.net';
  await night.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  await night.api.chooseJob({ job: 'inbox' });
  await night.api.connect({ account: 'gmail', address });
  await night.until(state => state.gmail !== null);
  await night.api.createFirstAgent({ details: '' });
  await night.api.finishSetup();

  const page = await open();
  await page.setViewportSize({ width: 760, height: 480 });
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  const gmail = page.getByRole('group', { name: 'Gmail', exact: true });
  await expect(gmail.getByText(address, { exact: true })).toBeVisible();
  const row = gmail.locator('.connection-row');
  expect(
    await row.evaluate(element => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);
  await gmail.getByRole('button', { name: 'Gmail', exact: true }).click();
  await expect(gmail.getByRole('button', { name: 'Disconnect' })).toBeVisible();
});

test('a job that needs a question answered, from pick to result', async ({
  night,
  open,
}) => {
  await night.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  const page = await open();
  await expect(page.getByRole('button', { name: /noise|trip/ })).toHaveCount(2);
  if (shots) await page.screenshot({ path: `${shots}/65-jobs.png` });
  await page.getByRole('button', { name: /Keep up with customers/ }).click();
  await page.getByRole('button', { name: 'Pick something else' }).click();
  await page.getByRole('button', { name: /Catch price drops/ }).click();

  const go = page.getByRole('button', { name: 'Continue' });
  await expect(go).toBeDisabled();
  await page
    .getByLabel(/What’s on your wishlist/)
    .fill('A tent from https://tents.example/two under $250');
  if (shots) await page.screenshot({ path: `${shots}/66-question.png` });
  await go.click();
  await expect(page.getByRole('main')).toContainText('under $250');

  night.web.page('https://tents.example/two', 'Now $219.');
  const paused = night.model.pause();
  night.model.script(
    'Deal watch',
    [{ call: 'open_page', args: { url: 'https://tents.example/two' } }],
    'The tent is **$219** today, under your $250.',
  );
  await page.getByRole('button', { name: 'Run it once' }).click();
  await paused.reached;
  await expect(page.getByText('Deal watch is running.')).toBeVisible();
  paused.open();
  await expect(page.getByText('Deal watch is done.')).toBeVisible();
  await expect(page.locator('strong', { hasText: '$219' })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/67-done.png` });
  await expect(page.getByText('From now on Deal watch')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Create a new agent' }),
  ).toBeVisible();
});

test('or in the user’s own words', async ({ night, open }) => {
  await night.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  const page = await open();
  const message = page.getByLabel('Message');
  await message.fill('Remind me to water the plants');
  await message.press('Enter');
  await expect(page.locator('.mine')).toHaveText(
    'Remind me to water the plants',
  );
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('button', { name: 'Run it once' })).toBeEnabled();
});

test('more can be connected in the first conversation', async ({
  night,
  open,
}) => {
  await using tasks = await tasksServer({ key: 'k-123' });
  await night.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  const page = await open();
  await page.getByRole('button', { name: /Catch price drops/ }).click();
  await page.getByLabel(/What’s on your wishlist/).fill('A tent');
  await page.getByRole('button', { name: 'Add more connections' }).click();
  await expect(page.getByRole('group', { name: 'Gmail' })).toBeVisible();
  const address = page.getByLabel('MCP server address');
  await address.fill(tasks.address);
  await address.press('Enter');
  await page.getByLabel('Key for this server').fill('k-123');
  await page.getByLabel('Key for this server').press('Enter');
  await expect(page.getByLabel('Use Tasks')).toBeChecked();
  if (shots) await page.screenshot({ path: `${shots}/76-more.png` });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('button', { name: 'Run it once' })).toBeVisible();
  const [server] = night.api.state().servers;
  const users = await night.api.whoUses();
  expect(users[server?.id ?? '']).toEqual(['deal-watch']);
});

test('add a server of your own, switch it on for an agent, and take it away', async ({
  night,
  open,
}) => {
  await using tasks = await tasksServer({ key: 'k-123' });
  await night.setUpInbox();
  await night.api.finishSetup();
  const page = await open();
  await page.getByRole('button', { name: 'Connections' }).click();
  const address = page.getByLabel('MCP server address');
  await address.fill('http://tasks.example');
  await address.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Use an https address.');
  await address.fill(tasks.address);
  await address.press('Enter');
  await expect(page.getByRole('alert')).toContainText('needs a key');
  if (shots) await page.screenshot({ path: `${shots}/68-key.png` });
  await page.getByLabel('Key for this server').fill('k-123');
  await page.getByLabel('Key for this server').press('Enter');

  const server = page.getByRole('group', { name: 'Tasks', exact: true });
  await expect(server).toContainText('127.0.0.1');
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await agentSettings(page, 'Permissions');
  const use = page.getByRole('switch', { name: 'Tasks', exact: true });
  await expect(use).not.toBeChecked();
  await use.click();
  await expect(use).toBeChecked();

  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  await server
    .getByRole('button', { name: 'Tasks', exact: true })
    .press('Enter');
  await expect(server.getByRole('switch')).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/69-connections.png` });
  await server.getByRole('button', { name: 'Remove' }).click();
  await expect(server).toBeHidden();
  expect(night.api.state().servers).toEqual([]);
});

test('connect a built-in server from the keyboard, with a key if it wants one', async ({
  night,
  open,
}) => {
  await using tasks = await tasksServer({ key: 'k-123' });
  night.known.push({
    name: 'Chores',
    note: 'Your chores.',
    url: tasks.address,
  });
  await night.setUpInbox();
  await night.api.finishSetup();
  const page = await open();
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search connections' });
  await search.fill('monarch');
  const monarch = page.getByRole('group', { name: 'Monarch', exact: true });
  await expect(monarch.getByRole('button', { name: 'Connect' })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/70-monarch.png` });
  await search.fill('');

  const chores = page.getByRole('group', { name: 'Chores', exact: true });
  const connect = chores.getByRole('button', { name: 'Connect' });
  await connect.press('Enter');
  const key = chores.getByLabel('Key for Chores');
  await expect(key).toBeFocused();
  await expect(chores.getByRole('alert')).toContainText('needs a key');
  await chores.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(key).toHaveCount(0);
  await expect(connect).toBeFocused();

  await connect.press('Enter');
  await key.fill('k-123');
  await key.press('Enter');
  const row = chores.getByRole('button', { name: 'Chores', exact: true });
  await expect(row).toBeVisible();
  await expect(connect).toHaveCount(0);
  await row.press('Enter');
  await chores.getByRole('button', { name: 'Remove' }).press('Enter');
  await expect(connect).toBeVisible();
});
