import type { Harness } from '@nightwatch/testkit';
import { agentSettings, expect, test } from './app.ts';

const shots = process.env.SCREENS;

async function ready(night: Harness) {
  await night.setUpInbox();
  await night.api.finishSetup();
}

test('make an agent, try it, give it times, archive it and delete it', async ({
  night,
  open,
}) => {
  await ready(night);
  const page = await open();
  await page.getByRole('button', { name: 'Create a new agent' }).click();
  await page
    .getByRole('textbox', { name: 'What should it take care of?' })
    .fill('watch the bike');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('region', { name: 'Watch the bike' }),
  ).toContainText('Asks first');

  night.model.script('Watch the bike', 'It’s $1,180 today.');
  await page.getByRole('button', { name: 'Run it once' }).click();
  await expect(page.getByText('It’s $1,180 today.')).toBeVisible();
  const original = page
    .locator('summary')
    .filter({ hasText: 'Original instructions' });
  const prompt = page
    .locator('blockquote')
    .filter({ hasText: /^Watch the bike$/ });
  await expect(original).toBeVisible();
  await expect(prompt).toBeHidden();
  await original.press('Enter');
  await expect(prompt).toBeVisible();
  if (shots)
    await page.screenshot({ path: `${shots}/88-original-instructions.png` });

  await agentSettings(page, 'Instructions');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page
    .getByRole('textbox', { name: 'Instructions' })
    .fill('Watch the bike. Never buy it.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Never buy it.')).toBeVisible();

  await agentSettings(page, 'General');
  await page.getByRole('button', { name: 'Add a time' }).click();
  await page
    .getByRole('combobox', { name: 'How often' })
    .selectOption('Every weekday');
  await page
    .getByRole('combobox', { name: 'Around or exactly' })
    .selectOption('exactly at');
  await page.getByRole('textbox', { name: 'Time' }).fill('09:30');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(
    page
      .getByRole('tabpanel', { name: 'General' })
      .getByText('Every weekday at 9:30 am'),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Watch the bike' }),
  ).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveAttribute(
    'placeholder',
    'Message Main',
  );

  await page.getByRole('button', { name: '1 archived' }).click();
  const archived = page.getByRole('group', { name: 'Watch the bike' });
  await expect(archived).toContainText('Archived December 2');
  if (shots) await page.screenshot({ path: `${shots}/87-archived.png` });
  await archived.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('It’s $1,180 today.')).toBeVisible();

  await agentSettings(page, 'General');
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await page.getByRole('button', { name: '1 archived' }).click();
  await archived.getByRole('button', { name: 'Delete' }).click();
  await expect(archived).toContainText('This can’t be undone.');
  await archived.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.getByText('Nothing here.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'archived' })).toBeHidden();
});

test('memory can be read, edited, and corrected by chat', async ({
  night,
  open,
}) => {
  await ready(night);
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  night.model.script(
    'Mailroom',
    [{ call: 'save_memory', args: { note: 'Signs as M with family' } }],
    'Noted.',
  );
  await agentSettings(page, 'Memory');
  await page
    .getByRole('textbox', { name: 'Message' })
    .fill('I sign as M with family');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Noted.')).toBeVisible();
  await agentSettings(page, 'Memory');
  await expect(page.getByRole('listitem')).toHaveText('Signs as M with family');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('textbox', { name: 'Memory' }).fill('Signs as Maya.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Signs as Maya.')).toBeVisible();
});

test('Main hands work to another agent and reports back', async ({
  night,
  open,
}) => {
  await ready(night);
  const handoff = 'Check the past week for messages from Priya.';
  night.model.script(
    'Main',
    [{ call: 'message_agent', args: { agent: 'inbox', text: handoff } }],
    'Mailroom is on it.',
    'Priya wrote.',
  );
  night.model.script('Mailroom', 'Priya.');
  const page = await open();
  await page.getByRole('textbox', { name: 'Message' }).fill('Who wrote?');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Priya wrote.')).toBeVisible();
  const sent = page.locator('summary').filter({ hasText: 'Sent to Mailroom' });
  const message = page.locator('blockquote').filter({ hasText: handoff });
  await expect(sent).toBeVisible();
  await expect(sent.locator('.nw-agent-icon + span')).toHaveText('Mailroom');
  const [iconCenter, nameCenter] = await sent
    .locator('.chat-agent-name')
    .evaluate(label =>
      Array.from(label.children, child => {
        const { top, height } = child.getBoundingClientRect();
        return top + height / 2;
      }),
    );
  expect(iconCenter).toBeCloseTo(nameCenter ?? 0);
  await expect(message).toBeHidden();
  await sent.click();
  await expect(message).toBeVisible();
  await sent.click();
  await expect(message).toBeHidden();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  const received = page
    .locator('summary')
    .filter({ hasText: 'Main sent a message' });
  await expect(received).toBeVisible();
  await expect(received.locator('.nw-agent-icon + span')).toHaveText('Main');
  await expect(message).toBeHidden();
  await received.press('Enter');
  await expect(message).toBeVisible();
});

test('an agent is renamed where its settings are', async ({ night, open }) => {
  await ready(night);
  await night.api.createAgent({ job: 'Watch the bike' });
  const page = await open();
  const agents = page.getByRole('navigation');
  await agents.getByRole('button', { name: 'Mailroom' }).click();
  await page.getByRole('tab', { name: 'Settings' }).click();
  const name = page.getByRole('textbox', { name: 'Agent’s name' });
  await name.fill('watch the Bike');
  await name.press('Enter');
  await expect(page.getByRole('alert')).toContainText('already is an agent');
  await name.fill('Postie');
  await name.press('Enter');
  await expect(agents.getByRole('button', { name: 'Postie' })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/81-general.png` });
});

test('Settings shows tokens by provider and by agent', async ({
  night,
  open,
}) => {
  await ready(night);
  await night.api.runAgent({ agentId: 'inbox' });
  await night.api.send({ agentId: 'main', text: 'Hi' });
  await night.daemon.idle();
  const page = await open();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Usage' }).click();
  const provider = page.getByRole('list', { name: 'By provider' });
  await expect(
    provider.getByRole('listitem', { name: 'Ollama, Test model' }),
  ).toContainText('written');
  const agent = page.getByRole('list', { name: 'By agent' });
  await expect(agent.getByRole('listitem')).toHaveCount(2);
  await expect(agent.getByRole('listitem', { name: 'Mailroom' })).toBeVisible();
  await agent.scrollIntoViewIfNeeded();
  if (shots) await page.screenshot({ path: `${shots}/82-tokens.png` });
});

test('unsubscribing is asked for, sender by sender', async ({
  night,
  open,
}) => {
  await ready(night);
  const digest = night.mail.inbox.find(({ id }) => id === '2');
  if (digest)
    digest.unsubscribe = { how: 'press', url: 'https://figma.example/leave' };
  night.model.script(
    'Mailroom',
    [{ call: 'unsubscribe_email', args: { ids: ['1', '2'] } }],
    'Asked.',
  );
  await night.api.send({ agentId: 'inbox', text: 'Anything I never read?' });
  await night.daemon.idle();
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await expect(
    page.locator('.chat-main').getByText('Unsubscribe from 1 sender'),
  ).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/83-unsubscribe.png` });
  await page.getByRole('button', { name: /^Worked/ }).click();
  await page
    .getByRole('button', { name: /^Unsubscribe from 2 senders/ })
    .click();
  await expect(
    page.getByText('Skipped 1: missing List-Unsubscribe header.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Unsubscribe', exact: true }).click();
  await expect.poll(() => night.mail.unsubscribed.length).toBe(1);

  await agentSettings(page, 'Permissions');
  await page
    .locator('.access-row')
    .filter({ hasText: /^Reversible.*allow, 2 ask, 6 deny/ })
    .getByRole('button', { name: 'Reversible' })
    .click();
  await expect(page.getByText('Agents with a last day.')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/84-kinds.png` });
});

test('a manual unsubscribe opens for the user and is only marked opened', async ({
  night,
  open,
}) => {
  await ready(night);
  const digest = night.mail.inbox.find(({ id }) => id === '2');
  const url = 'https://figma.example/leave?id=1';
  if (digest) digest.html = `<a href="${url}">Unsubscribe</a>`;
  night.model.script(
    'Mailroom',
    [{ call: 'unsubscribe_email', args: { ids: ['2'] } }],
    'There’s a link for you.',
  );
  await night.api.send({ agentId: 'inbox', text: 'Unsubscribe me from Figma' });
  await night.daemon.idle();

  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  const link = page.getByRole('link', { name: 'Open unsubscribe page' });
  await expect(link).toHaveAttribute('href', url);
  await expect(page.getByText('figma.example', { exact: true })).toBeVisible();
  await expect(
    page
      .locator('.chat-main')
      .getByText('Open the page to unsubscribe yourself.', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Unsubscribe', exact: true }),
  ).toHaveCount(0);
  expect(night.mail.unsubscribed).toEqual([]);

  // Keep the test in the app. Enter still exercises the link's click handler.
  await link.evaluate(element => {
    element.addEventListener('click', event => event.preventDefault());
  });
  await link.press('Enter');
  await expect(
    page.getByRole('button', { name: /Unsubscribe from Figma.*Opened/ }),
  ).toBeVisible();
  expect(night.mail.unsubscribed).toEqual([]);
});

test('a run asked for in Main’s chat shows its progress and outcome there', async ({
  night,
  open,
}) => {
  await ready(night);
  // The model and Flue stamp messages with the real time, so the pause before
  // the second message is made by moving that.
  const real = Date.now.bind(Date);
  // Flue holds on to the function, so what it returns changes instead.
  let back = 3 * 3_600_000;
  Date.now = () => real() - back;
  try {
    night.model.script('Main', 'Hello.');
    const page = await open();
    const ask = async (text: string) => {
      await page.getByRole('textbox', { name: 'Message' }).fill(text);
      await page.keyboard.press('Enter');
    };
    await ask('Hi');
    await expect(page.getByText('Hello.')).toBeVisible();
    back = 0;

    night.model.script(
      'Main',
      [{ call: 'run_agent', args: { agent: 'inbox' } }],
      'Mailroom is off.',
      'Mailroom finished. Nothing new to sort.',
    );
    let finish = () => {};
    const waiting = new Promise<void>(done => (finish = done));
    night.model.script('Mailroom', async () => {
      await waiting;
      return 'All clear.';
    });
    await ask('Run Mailroom again');
    const reply = page.getByText('Mailroom is off.');
    await expect(reply).toBeVisible();
    const stop = page.getByRole('button', { name: 'Stop' }).first();
    await expect(stop).toBeInViewport();
    // Below what was just said, not up with the list.
    const top = async (at: typeof stop) => (await at.boundingBox())?.y ?? 0;
    expect(await top(stop)).toBeGreaterThan(await top(reply));
    // One time above each part, and one for the last message.
    const time = /\d:\d\d [AP]M$/;
    const times = page.locator('.cause', { hasText: time });
    await expect(times).toHaveCount(2);
    const asked = page.getByText('Run Mailroom again');
    expect(await top(times.last())).toBeLessThan(await top(asked));
    if (process.env.SCREENS)
      await page.screenshot({ path: `${process.env.SCREENS}/95-progress.png` });
    const result = page.getByText('Mailroom finished. Nothing new to sort.');
    await expect(result).toBeHidden();
    finish();
    await expect(stop).toBeHidden();
    await expect(result).toBeInViewport();
    const update = page
      .locator('.cause')
      .filter({ hasText: 'Update from Mailroom' });
    await expect(update).toBeVisible();
    await expect(update.locator('.nw-agent-icon')).toBeVisible();
    expect(await top(result)).toBeGreaterThan(await top(reply));
    await expect(page.getByTitle(time)).toHaveCount(5);
  } finally {
    Date.now = real;
  }
});

test('chat previews agent permissions and opens the approved agent', async ({
  night,
  open,
}) => {
  await ready(night);
  night.model.script(
    'Main',
    [
      {
        call: 'create_agent',
        args: {
          name: 'House',
          instructions: 'Get quotes for the fence.',
          needs: ['gmail'],
          temporary_until: '2026-12-29',
          runs: { repeat: 'every_night', task: 'Check quotes' },
        },
      },
    ],
    'Asked.',
  );
  const page = await open();
  await page
    .getByRole('textbox', { name: 'Message' })
    .fill('Make a temporary agent for house email');
  await page.keyboard.press('Enter');
  const row = page.locator('.chat-main').getByRole('button', {
    name: /Create an agent called House/,
  });
  await expect(row).toBeVisible();
  const card = page.getByRole('region', { name: 'House', exact: true });
  await expect(card).toContainText('Overnight, before 6 am');
  for (const label of ['Runs', 'On its own', 'Asks first', 'Never'])
    await expect(card.getByText(label, { exact: true })).toBeVisible();
  await expect(card).not.toContainText(/message other agents/i);
  await expect(card.getByRole('button')).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Create agent', exact: true })
    .press('Enter');
  await expect(row).toContainText('Created');
  if ((await row.getAttribute('aria-expanded')) === 'false')
    await row.press('Enter');
  await card.getByRole('button', { name: 'Edit' }).press('Enter');
  const editor = card.getByRole('textbox', { name: 'Instructions' });
  await expect(editor).toBeFocused();
  await editor.fill('Compare fence quotes.');
  await card.getByRole('button', { name: 'Save' }).press('Enter');
  await expect(card).toContainText('Compare fence quotes.');
  await card.getByRole('button', { name: 'Open House' }).press('Enter');
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveAttribute(
    'placeholder',
    'Message House',
  );
});

test('the sidebar and the header say how often an agent runs', async ({
  night,
  open,
}) => {
  await ready(night);
  const { agentId } = await night.api.createAgent({ job: 'watch the bike' });
  const page = await open();
  const nav = page.getByRole('navigation', { name: 'Agents' });
  const header = page.locator('.page-head');
  const bike = nav.getByRole('button', { name: 'Watch the bike' });
  await expect(
    nav.getByRole('button', { name: 'Mailroom' }).getByText('Nightly'),
  ).toBeVisible();
  await expect(bike.locator('.agent-often')).toHaveCount(0);
  await bike.click();
  await expect(header).toContainText('Runs only when asked');

  await night.api.addTime({
    agentId,
    time: { kind: 'once', date: '2026-12-31', time: '16:00', task: 'Look' },
  });
  await expect(bike.getByText('Once')).toBeVisible();
  await expect(header).toContainText('around 4 pm');

  await nav.getByRole('button', { name: 'Mailroom' }).click();
  await expect(header).toContainText('Every night, any time before 6 am');
  if (shots) await page.screenshot({ path: `${shots}/89-how-often.png` });
  await night.api.updateAgent({ agentId: 'inbox', paused: true });
  await expect(
    nav.getByRole('button', { name: 'Mailroom' }).getByText('Paused'),
  ).toBeVisible();
  await expect(header).toContainText('Paused: Every night');

  await nav.getByRole('button', { name: 'Show constellations' }).click();
  await expect(nav.getByText('Paused')).toBeHidden();
});
