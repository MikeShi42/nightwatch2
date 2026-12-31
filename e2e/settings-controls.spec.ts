import type { ModelList } from '@nightwatch/shared';
import { agentSettings, expect, test } from './app.ts';
import { formatTokens } from '@nightwatch/shared';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test.beforeEach(async ({ night }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
});

test('Command-comma opens app Settings and moves keyboard focus there', async ({
  open,
}) => {
  const page = await open();
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.focus();
  await page.keyboard.press(',');
  await expect(message).toHaveValue(',');

  await page.keyboard.press('Meta+,');

  const settings = page.getByRole('heading', { name: 'Settings' });
  await expect(settings).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('tab', { name: 'Model' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('searchbox', { name: 'Search models' }),
  ).toBeFocused();
  await expect(
    page.getByRole('button', { name: 'Show sidebar' }),
  ).toBeVisible();
});

test('search settings keep the local provider when switching to ChatGPT', async ({
  night,
  open,
}) => {
  const page = await open();
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  const search = page.getByRole('group', { name: 'Web', exact: true });
  const web = search.getByRole('button', { name: 'Web', exact: true });
  await expect(web).toHaveAttribute('aria-expanded', 'false');
  await web.press('Enter');
  await expect(web).toHaveAttribute('aria-expanded', 'true');
  await web.press('Space');
  await expect(web).toHaveAttribute('aria-expanded', 'false');
  await expect(web).toBeFocused();
  await web.press('Enter');
  const provider = search.getByRole('combobox', { name: 'Local model search' });
  await expect(provider).toHaveValue('duckduckgo');
  await provider.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(provider).toBeFocused();
  await expect(provider).toHaveCSS('outline-color', 'rgb(255, 255, 255)');
  await provider.selectOption('parallel');
  await expect(provider).toHaveValue('parallel');

  await provider.selectOption('exa');
  const addKey = search.getByRole('button', { name: 'Add Exa API key' });
  await addKey.press('Enter');
  const key = search.getByLabel('Exa API key', { exact: true });
  await expect(key).toBeFocused();
  await key.press('Escape');
  await expect(addKey).toBeFocused();
  await addKey.press('Space');
  await key.fill('exa-fixture-key');
  await key.press('Enter');
  await expect(
    search.getByRole('button', { name: 'Change Exa API key' }),
  ).toBeFocused();
  await expect(search.getByText('API key saved')).toBeVisible();

  await night.api.signInToChatGpt();
  night.model.signIn.resolve();
  await night.daemon.idle();
  await night.api.chooseModel({ provider: 'chatgpt', id: 'gpt-6.2-sol' });
  await expect(provider).toHaveValue('exa');
  await expect(page.getByText(/ChatGPT|OpenAI/)).toHaveCount(0);

  await night.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  await expect(provider).toHaveValue('exa');
  await expect(search.getByText('API key saved')).toBeVisible();
});

test('searching connections finds the web search settings', async ({
  open,
}) => {
  const page = await open();
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  const web = page.getByRole('group', { name: 'Web', exact: true });
  const words = page.getByRole('searchbox', { name: 'Search connections' });
  await words.fill('parallel');
  await expect(web).toBeVisible();
  await expect(page.getByText('Nothing matches.')).toHaveCount(0);
  await words.fill('gmail');
  await expect(web).toHaveCount(0);
});

test('the model picker manages one ChatGPT connection from the keyboard', async ({
  night,
  open,
}) => {
  const page = await open();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const chatGpt = page.getByRole('button', { name: 'ChatGPT', exact: true });
  await chatGpt.press('Enter');
  const signIn = page.getByRole('button', { name: 'Sign in to ChatGPT' });
  const cancel = page.getByRole('button', { name: 'Cancel sign-in' });
  await signIn.press('Enter');
  await expect(cancel).toBeFocused();
  await cancel.press('Space');
  await expect(signIn).toBeFocused();

  await signIn.press('Space');
  await expect(cancel).toBeFocused();
  night.model.signIn.resolve();
  await expect(chatGpt).toBeFocused();
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
  await signOut.press('Enter');
  await expect(signIn).toBeFocused();
  await expect(signOut).toHaveCount(0);
});

test('the model picker shows more Gemini models and changes the key in use', async ({
  night,
  open,
}) => {
  const listModels = night.model.list;
  night.model.list = async () => {
    const list: ModelList = await listModels();
    const gemini = list.groups.find(({ provider }) => provider === 'gemini');
    const helium = gemini?.models[0];
    if (!helium) throw new Error('Missing Gemini fixture');
    helium.featured = true;
    helium.efforts = ['low', 'high'];
    gemini.models.push(
      { ...helium, id: 'argon', label: 'Gemini 4 Argon', featured: false },
      { ...helium, id: 'pro', label: 'Gemini 2.5 Pro', featured: false },
    );
    return list;
  };
  const openModel = night.model.open;
  night.model.open = async ref => ({
    ...(await openModel(ref)),
    label: ref.id === 'argon' ? 'Gemini, Gemini 4 Argon' : 'Gemini Helium',
  });
  await night.api.addGeminiKey({ key: 'good-old' });
  await night.api.chooseModel({ provider: 'gemini', id: 'gemini-helium' });

  const page = await open();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const models = page
    .getByRole('radiogroup', { name: 'Gemini' })
    .getByRole('radio');
  await expect(models).toHaveCount(1);
  await page.getByRole('button', { name: 'View more' }).press('Enter');
  await expect(models).toHaveCount(3);
  await page.getByRole('radio', { name: 'Gemini 4 Argon' }).press('Space');
  await expect.poll(() => night.api.state().model?.id).toBe('argon');
  await expect(
    page.getByText('Using Gemini, Gemini 4 Argon for everything'),
  ).toBeVisible();
  // The one in use stays in the short list.
  await page.getByRole('button', { name: 'Show fewer' }).press('Enter');
  await expect(models).toHaveCount(2);
  await expect(
    page.getByRole('radio', { name: 'Gemini 4 Argon' }),
  ).toBeChecked();

  await page.getByRole('button', { name: 'Reasoning effort, Default' }).click();
  await page.getByRole('button', { name: 'High', exact: true }).press('Enter');
  await expect.poll(() => night.api.state().model?.effort).toBe('high');

  const change = page.getByRole('button', { name: 'Change your key' });
  const key = page.getByLabel('Your Gemini API key');
  await change.press('Enter');
  await expect(key).toBeFocused();
  await page
    .getByRole('button', { name: 'Cancel', exact: true })
    .press('Enter');
  await expect(change).toBeFocused();

  await change.press('Space');
  await key.fill('wrong');
  await key.press('Enter');
  await expect(page.getByRole('alert')).toContainText('didn’t accept');
  if (process.env.SCREENS)
    await page.screenshot({ path: `${process.env.SCREENS}/gemini-key.png` });
  await key.fill('good-new');
  await key.press('Enter');
  await expect(change).toBeFocused();
  expect(night.model.keys).toEqual(['good-old', 'good-new']);
  if (process.env.SCREENS)
    await page.screenshot({ path: `${process.env.SCREENS}/gemini-more.png` });
});

test('cloud search can use a standalone provider independently of local search', async ({
  night,
  open,
}) => {
  await night.api.signInToChatGpt();
  night.model.signIn.resolve();
  await night.daemon.idle();
  await night.api.chooseModel({ provider: 'chatgpt', id: 'gpt-6.2-sol' });
  const page = await open();
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  const search = page.getByRole('group', { name: 'Web', exact: true });
  await search.getByRole('button', { name: 'Web', exact: true }).press('Enter');
  const cloud = search.getByRole('combobox', { name: 'Cloud model search' });
  const local = search.getByRole('combobox', { name: 'Local model search' });
  await expect(cloud).toHaveValue('model');
  await cloud.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(cloud).toBeFocused();
  await expect(cloud).toHaveCSS('outline-color', 'rgb(255, 255, 255)');
  await cloud.selectOption('parallel');
  await expect
    .poll(() => night.api.state().settings)
    .toMatchObject({
      cloudSearchProvider: 'parallel',
      searchProvider: 'duckduckgo',
    });
  await expect(search.getByRole('button', { name: /ChatGPT/ })).toHaveCount(0);
  await night.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  await expect(local).toHaveValue('duckduckgo');
  await local.selectOption('exa');
  await expect(cloud).toHaveValue('parallel');
});

test('General keeps scheduling options behind shaped keyboard controls', async ({
  night,
  open,
}) => {
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await page.getByRole('tab', { name: 'Settings' }).click();

  const general = page.getByRole('tab', { name: 'General' });
  const panel = page.getByRole('tabpanel', { name: 'General' });
  const name = panel.getByRole('textbox', { name: 'Agent’s name' });
  await expect(name).toBeVisible();
  await general.press('Tab');
  await expect(name).toBeFocused();
  await expect(name).toHaveCSS('height', '40px');
  await expect(name).toHaveCSS('outline-style', 'solid');
  await expect(name).toHaveCSS('outline-color', 'rgb(255, 255, 255)');

  const scheduled = panel.getByRole('switch', { name: 'Scheduled runs' });
  await name.press('Tab');
  await expect(scheduled).toBeFocused();
  const wasOn = (await scheduled.getAttribute('aria-checked')) === 'true';
  await scheduled.press('Space');
  await expect(scheduled).toHaveAttribute('aria-checked', String(!wasOn));
  await expect
    .poll(async () => (await night.api.agent({ agentId: 'inbox' })).paused)
    .toBe(wasOn);
  await expect(scheduled).toBeFocused();
  await expect(scheduled).toHaveCSS('outline-width', '2px');
  const note = panel.getByText(
    'Message it any time and it answers right away.',
  );
  await expect(note).toHaveCSS('color', 'rgb(150, 150, 157)');
  await note.click();
  await expect(scheduled).toHaveAttribute('aria-checked', String(!wasOn));

  const addTime = panel.getByRole('button', { name: 'Add a time' });
  await expect(addTime).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(addTime).toHaveCSS('background-color', 'rgb(42, 43, 48)');
  await addTime.press('Enter');
  const frequency = panel.getByRole('combobox', { name: 'How often' });
  await expect(frequency).toBeFocused();
  await expect(frequency).toHaveCSS('height', '34px');
  await expect(frequency).toHaveCSS('border-top-width', '1px');
  await expect(frequency).not.toHaveCSS('background-image', 'none');
  await expect(frequency.locator('option')).toHaveText([
    'Every night',
    'Every day',
    'Every weekday',
    'Once',
  ]);
  await frequency.press('Escape');
  await expect(addTime).toBeFocused();

  const busy = panel.getByRole('combobox', { name: 'If your Mac is busy' });
  await expect(busy.locator('option')).toHaveText([
    'Waits until it’s idle',
    'Runs anyway',
  ]);
  const info = panel.getByText('If your Mac is busy', { exact: true });
  await info.click();
  await expect(busy).not.toBeFocused();
  const lasts = panel.getByRole('combobox', { name: 'Lasts' });
  await expect(lasts.locator('option')).toHaveText([
    'Until you archive it',
    'Until a day',
  ]);
  await lasts.selectOption('day');
  const lastDay = panel.getByRole('textbox', { name: 'Last day' });
  await expect(lastDay).toBeVisible();
  await lasts.press('Tab');
  await expect(lastDay).toBeFocused();
  const model = page.getByRole('button', { name: /^Model, Test model/ });
  await expect(model).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(model).toHaveCSS('background-color', 'rgb(19, 20, 23)');
});

test('agent tabs and editors manage keyboard focus', async ({ open }) => {
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await page.getByRole('tab', { name: 'Settings' }).click();
  const general = page.getByRole('tab', { name: 'General' });
  const instructions = page.getByRole('tab', { name: 'Instructions' });
  const memory = page.getByRole('tab', { name: 'Memory' });
  await general.press('ArrowRight');
  await expect(instructions).toBeFocused();
  await expect(instructions).toHaveAttribute('aria-selected', 'true');

  const panel = page.getByRole('tabpanel', { name: 'Instructions' });
  const edit = panel.getByRole('button', { name: 'Edit' });
  await expect(edit).toBeVisible();
  await expect(
    panel.getByRole('heading', { name: 'Instructions' }),
  ).toBeVisible();
  await instructions.press('Tab');
  await expect(edit).toBeFocused();
  await edit.press('Enter');
  const editor = panel.getByRole('textbox', { name: 'Instructions' });
  await expect(editor).toBeFocused();
  await editor.fill('A draft to discard');
  await editor.press('Escape');
  await expect(edit).toBeFocused();
  await expect(panel).not.toContainText('A draft to discard');
  await edit.press('Enter');
  await editor.fill('Only sort the inbox.');
  const save = panel.getByRole('button', { name: 'Save' });
  await expect(save).toHaveCSS('background-color', 'rgb(45, 226, 245)');
  await expect(save).toHaveCSS('color', 'rgb(0, 20, 23)');
  await save.press('Enter');
  await expect(edit).toBeFocused();
  await expect(panel).toContainText('Only sort the inbox.');

  await instructions.press('End');
  await expect(memory).toBeFocused();
  const remembered = page.getByRole('tabpanel', { name: 'Memory' });
  await expect(
    remembered.getByRole('heading', { name: 'Memory' }),
  ).toBeVisible();
  await expect(remembered).toContainText('Nothing yet');
  await memory.press('Home');
  await expect(general).toBeFocused();
});

test('permission and app settings controls keep their shape and keyboard behavior', async ({
  open,
}) => {
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await agentSettings(page, 'Permissions');
  const gmail = page.getByRole('region', { name: 'Gmail' });
  const expand = gmail.getByRole('button', { name: /^Non-reversible/ });
  await expect(expand).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(expand).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(expand).toHaveText('Non-reversible');
  await expand.press('Enter');
  await expect(expand).toHaveAttribute('aria-expanded', 'true');
  const reply = gmail.getByRole('group', {
    name: 'Reply in a thread you’re in',
  });
  const allow = reply.getByRole('button', { name: 'Allow' });
  await allow.press('Space');
  await expect(allow).toHaveAttribute('aria-pressed', 'true');
  await expect(allow).toBeFocused();

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const tabs = page.getByRole('tablist', { name: 'App settings' });
  const tab = (name: string) => tabs.getByRole('tab', { name });
  await expect(tabs.getByRole('tab')).toHaveText([
    'Model',
    'Usage',
    'Schedule',
    'Skills',
    'General',
  ]);
  await expect(tab('Model')).toHaveAttribute('aria-selected', 'true');
  await tab('Model').press('End');
  await expect(tab('General')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Reset setup' })).toBeVisible();
  await tab('General').press('Home');
  await expect(tab('Model')).toBeFocused();
  await tab('Model').press('ArrowRight');
  await expect(tab('Usage')).toBeFocused();
  await tab('Usage').press('ArrowRight');
  await expect(tab('Schedule')).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Schedule' })).toBeVisible();
  const plugged = page.getByRole('switch', { name: 'Only when plugged in' });
  await expect(plugged).toHaveCSS('width', '42px');
  const wasOn = (await plugged.getAttribute('aria-checked')) === 'true';
  await plugged.press('Space');
  await expect(plugged).toHaveAttribute('aria-checked', String(!wasOn));
  await expect(plugged).toBeFocused();
  const idle = page.getByRole('combobox', {
    name: 'Start after your Mac is idle for',
  });
  await expect(idle).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(idle).toHaveCSS('border-top-width', '1px');
});

test('permission choices use colored outlines for mixed groups and fills for uniform groups', async ({
  night,
  open,
}) => {
  await night.api.setAccess({
    agentId: 'inbox',
    connection: 'gmail',
    actions: ['reply'],
    access: 'allow',
  });
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await agentSettings(page, 'Permissions');
  const group = page.getByRole('group', { name: 'Gmail, Non-reversible' });
  const colors = [
    { name: 'Allow', outline: 'rgb(45, 226, 245)', fill: 'rgb(45, 226, 245)' },
    { name: 'Ask', outline: 'rgb(227, 184, 107)', fill: 'rgb(227, 184, 107)' },
    { name: 'Deny', outline: 'rgb(138, 138, 145)', fill: 'rgb(72, 72, 76)' },
  ];
  for (const { name, outline } of colors) {
    const choice = group.getByRole('button', { name });
    await expect(choice).toHaveAttribute('aria-pressed', 'mixed');
    await expect(choice).toHaveCSS('border-top-color', outline);
    await expect(choice).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }

  for (const { name, fill } of colors) {
    const choice = group.getByRole('button', { name });
    await choice.press('Space');
    await expect(choice).toBeFocused();
    await expect(choice).toHaveCSS('outline-color', 'rgb(255, 255, 255)');
    await expect(choice).toHaveAttribute('aria-pressed', 'true');
    await expect(choice).toHaveCSS('background-color', fill);
    await expect(group.getByRole('button', { pressed: false })).toHaveCount(2);
  }
});

test('token usage shows counts in dot tooltips and fills every dot', async ({
  night,
  open,
}) => {
  const db = new DatabaseSync(join(night.data, 'nightwatch.sqlite'));
  try {
    const add = db.prepare(
      `INSERT INTO model_calls
       (at, agent_id, agent, provider, model, input, cached, output)
       VALUES (?, 'old-agent', 'Old agent', 'ollama', 'Test model', ?, ?, ?)`,
    );
    add.run(new Date(2026, 11, 26, 8, 0).getTime(), 80, 19, 1);
    add.run(new Date(2026, 11, 27, 9, 0).getTime(), 125, 0, 0);
    add.run(new Date(2026, 11, 27, 21, 37).getTime(), 900, 98, 2);
  } finally {
    db.close();
  }
  night.clock.sleepUntil(new Date(2026, 11, 28, 10, 15).getTime());
  await night.api.send({ agentId: 'main', text: 'Hello' });
  await night.daemon.idle();
  const { providers } = await night.api.usage({ days: 1 });
  const provider = providers[0];
  if (!provider) throw new Error('The test model did not record usage.');
  const { input, cached, output } = provider;
  const total = formatTokens(input + cached + output);

  const page = await open();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Usage' }).click();
  const chart = page.getByRole('region', { name: 'Usage by day' });
  const yesterday = chart.getByRole('group', { name: /December 27/ });
  const recorded = yesterday.getByRole('button', {
    name: /^9:30 PM – 9:45 PM, 1,000 tokens, 98 from cache/,
  });
  await expect(recorded).toBeVisible();
  const tooltip = page.getByRole('tooltip');
  await expect(chart.getByText('1,125 tokens')).toHaveCount(0);
  await expect(tooltip).toHaveCount(0);
  await recorded.hover();
  await expect(
    tooltip.getByText('1,000 tokens', { exact: true }),
  ).toBeVisible();
  await expect(tooltip.getByText('1,125 tokens for the day')).toBeVisible();
  const dot = await recorded.boundingBox();
  const popup = await tooltip.boundingBox();
  if (!dot || !popup)
    throw new Error('The hovered dot and tooltip must be visible.');
  expect(Math.abs(popup.y + popup.height / 2 - dot.y)).toBeLessThan(80);
  await tooltip.hover();
  await expect(tooltip).toBeVisible();
  await chart.getByRole('heading').hover();
  await expect(tooltip).toHaveCount(0);

  const historical = chart.getByRole('group', { name: /December 26/ });
  await expect(historical.getByRole('button')).toHaveCount(96);
  const unused = historical.getByRole('button', { name: /^12:00 AM/ });
  await expect(unused).toHaveCSS('background-color', 'rgb(238, 252, 255)');
  await unused.hover();
  await expect(tooltip.getByText('100 tokens for the day')).toBeVisible();

  const today = chart.getByRole('group', { name: /December 28/ });
  await expect(today.getByRole('button')).toHaveCount(96);
  const empty = today.getByRole('button', {
    name: /^10:00 AM – 10:15 AM, 0 tokens/,
  });
  await expect(empty).toHaveCSS('background-color', 'rgb(238, 252, 255)');
  await empty.focus();
  await empty.press('ArrowRight');
  const busy = today.getByRole('button', {
    name: new RegExp(`^10:15 AM – 10:30 AM, ${total} tokens`),
  });
  await expect(busy).toBeFocused();
  await expect(busy).toHaveCSS('outline-color', 'rgb(255, 255, 255)');
  await expect(busy).not.toHaveCSS('background-color', 'rgb(238, 252, 255)');
  await expect(
    tooltip.getByText(`${formatTokens(cached)} from cache`, { exact: true }),
  ).toBeVisible();
  await busy.press('Escape');
  await expect(tooltip).toHaveCount(0);
  await expect(busy).toBeFocused();
  await busy.press('Enter');
  await expect(tooltip).toBeVisible();
  await busy.press('End');
  await expect(today.getByRole('button', { name: /^11:45 PM/ })).toBeFocused();

  const period = page.getByRole('combobox', { name: 'Tokens used in' });
  await period.focus();
  await period.selectOption({ label: 'Today' });
  await expect(period).toBeFocused();
  await expect(historical).toHaveCount(0);
  await expect(today.getByRole('button')).toHaveCount(96);
  await expect(tooltip).toHaveCount(0);

  night.clock.sleepUntil(new Date(2026, 11, 28, 11, 15).getTime());
  await night.api.send({ agentId: 'main', text: 'Hello again' });
  await night.daemon.idle();
  const later = today.getByRole('button', {
    name: /^11:15 AM – 11:30 AM, [1-9][\d,]* tokens/,
  });
  await expect(later).toBeVisible();
  await later.hover();
  await expect(tooltip.getByText('Dec 28 · 11:15 AM – 11:30 AM')).toBeVisible();
});
