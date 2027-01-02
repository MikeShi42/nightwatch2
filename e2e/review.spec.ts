import type { Harness } from '@nightwatch/testkit';
import { expect, showHandled, showList, test } from './app.ts';

const shots = process.env.SCREENS;

async function withItems(night: Harness) {
  await night.setUpInbox();
  await night.api.finishSetup();
  await night.api.seen();
  const file = (call: string, title: string, reason: string, more = {}) => ({
    call,
    args: { title, reason, topic: title, ...more },
  });
  night.model.script(
    'Mailroom',
    [
      file('tell_user', 'Your bike dropped to $1,180', 'Under your target', {
        link: { label: 'Open the listing', url: 'https://bikes.example/1' },
      }),
      file('ask_user', 'Pick a water heater quote', '$640 apart', {
        answers: [
          { name: 'Bayline Plumbing', value: '$2,890' },
          { name: 'Ortega and Sons', value: '$2,250' },
        ],
        button: 'Accept by email',
        other_button: 'Ask for a better price',
      }),
      file('report_problem', 'Your bank signed Money out', 'Since the 26th', {
        fix: 'Sign in again',
      }),
    ],
    'Done.',
  );
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();
}

test('proposed instructions can be edited at the minimum window size', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  const proposed = 'Keep the inbox clear. Only show decisions that need me.';
  const reason = 'ABNSXL6WXZ9872FAUKMN412BBEFLARSZYJQKZT399876MDV6TPA75NE19QY';
  night.model.script(
    'Main',
    [
      {
        call: 'edit_instructions',
        args: { agent: 'inbox', instructions: proposed, reason },
      },
    ],
    'Waiting for approval.',
  );
  await night.api.send({
    agentId: 'main',
    text: 'Change Mailroom’s instructions',
  });
  await night.pending();

  const page = await open();
  await page.setViewportSize({ width: 760, height: 480 });
  const heading = page.getByRole('button', { name: /^Change Mailroom/ });
  const review = page.locator('.nw-item').filter({ has: heading });
  const why = review.getByText(reason, { exact: true });
  await expect(why).toBeVisible();
  expect(
    await why.evaluate(element => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);
  await review.getByRole('button', { name: 'Edit' }).click();
  const editor = review.getByRole('textbox', { name: 'New instructions' });
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue(proposed);
  await expect(editor).toHaveCSS('resize', 'vertical');
  expect(
    await editor.evaluate(field => {
      const well = field.closest<HTMLElement>('.nw-message');
      if (!well)
        throw new Error('The instructions editor needs a preview well');
      const { paddingLeft, paddingRight } = getComputedStyle(well);
      const contentWidth =
        well.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      return Math.abs(contentWidth - field.getBoundingClientRect().width);
    }),
  ).toBeLessThanOrEqual(1);
  if (shots) await review.screenshot({ path: `${shots}/54-editing.png` });

  const revised = 'Flag deadlines first. Leave newsletters unread.';
  await editor.fill(revised);
  await review.getByRole('button', { name: 'Done' }).click();
  await expect(review.getByText(revised)).toBeVisible();
  await review.getByRole('button', { name: 'Use these' }).click();
  await expect(heading).toContainText('Changed');
  const { instructions } = await night.api.agent({ agentId: 'inbox' });
  expect(instructions.trim()).toBe(revised);
});

test('what needs the user and what is good to know, by keyboard', async ({
  night,
  open,
}) => {
  await withItems(night);
  const page = await open();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Two things need you',
  );
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    '2 need you',
    'Action needed',
    'FYI',
  ]);
  // The problem is first, and X leaves it.
  await expect(
    page.getByRole('button', { name: 'Sign in again' }),
  ).toBeVisible();
  await page.keyboard.press('x');
  await page.getByRole('radio', { name: /Ortega/ }).check();
  await page.getByRole('button', { name: 'Ask for a better price' }).click();
  await expect(
    page.getByRole('button', { name: /^Pick a water/ }),
  ).toContainText('Ortega and Sons');
  // The app says where a link goes, whatever its label claims.
  await expect(
    page.getByRole('link', { name: 'Open the listing' }),
  ).toHaveAttribute('href', 'https://bikes.example/1');
  await expect(page.getByText('bikes.example', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Nothing else needs you',
  );
  const quote = page.getByRole('button', { name: /^Pick a water/ });
  await quote.press('Enter');
  await expect(quote).toHaveAttribute('aria-expanded', 'true');
  await expect(
    page.getByText('You chose “Ask for a better price”.'),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Accept by email' }),
  ).toHaveCount(0);
  await night.daemon.idle();
  expect(
    night.model.turns.some(({ seen }) => seen.includes('Ask for a better')),
  ).toBe(true);
});

test('back after nine days, to a short list and what was cleared', async ({
  night,
  open,
}) => {
  await withItems(night);
  await night.api.updateAgent({ agentId: 'inbox', paused: false });
  night.clock.sleepUntil('2027-01-06T10:00:00-08:00');
  const page = await open();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Nothing needs you now',
  );
  await expect(page.getByText('You were away 9 days')).toContainText(
    'I cleared 3 older things.',
  );
  await page.getByRole('button', { name: 'Cleared 3 for you' }).click();
  await expect(
    page.getByRole('complementary', { name: 'Open items' }),
  ).toContainText('Your bike dropped');
});

test('update links show the full label and indicate they open a browser', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  const label =
    'View the round-trip economy fares from San Francisco to Shanghai on Cathay Pacific';
  const url = 'https://flights.example/shanghai';
  night.model.script(
    'Mailroom',
    [
      {
        call: 'tell_user',
        args: {
          title: 'Shanghai fare benchmark',
          reason: 'The fare dropped this morning',
          topic: 'Shanghai flights',
          link: { label, url },
        },
      },
      {
        call: 'tell_user',
        args: {
          title: 'Earlier fare benchmark',
          reason: 'A saved comparison',
          topic: 'Earlier flights',
          link: { label: 'Cathay’s Shanghai fare listin…', url },
        },
      },
    ],
    'Done.',
  );
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();

  const page = await open();
  await page.setViewportSize({ width: 760, height: 480 });
  await showList(page);
  const link = page.getByRole('link', { name: label, exact: true });
  await expect(link).toHaveAttribute('href', url);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAccessibleDescription('Opens in your browser');
  await expect(link.locator('svg')).toBeVisible();
  expect(
    await link.evaluate(element => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);

  await page.getByRole('button', { name: /^Earlier fare benchmark/ }).click();
  await expect(
    page.getByRole('link', { name: 'Open in browser' }),
  ).toHaveAttribute('href', url);
});

test('text that runs long can be read in full', async ({ night, open }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  const fact =
    'Cathay advertised March 25 to April 5 at $1,373 each ($2,746 for two), checked on December 30. Neither is a confirmed total for two seats.';
  const answer =
    'Shanghai first, then Shenzhen by train, and home from Hong Kong airport';
  const detail =
    'It avoids doubling back to Shanghai, but needs a ferry or a car to the airport on the last day';
  night.model.script(
    'Mailroom',
    [
      {
        call: 'tell_user',
        args: {
          title: 'Fares for the China trip',
          reason: 'Two routes are worth pricing',
          topic: 'fares',
          facts: [
            { name: 'Hong Kong round trip', value: fact },
            {
              name: 'Shenzhen to Hong Kong airport, by ferry or by car',
              value: '30 to 40 minutes',
            },
          ],
          offer: {
            label: 'Compare both routes on the same dates for two adults',
            does: 'price both and tell you which is cheaper.',
          },
        },
      },
      {
        call: 'ask_user',
        args: {
          title: 'Pick a route',
          reason: 'Before I price it',
          topic: 'route',
          answers: [
            { name: answer, detail, value: 'About $2,846 for two adults' },
            { name: 'Shanghai both ways', value: '$2,014' },
          ],
        },
      },
    ],
    'Done.',
  );
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();
  const page = await open();
  await page.setViewportSize({ width: 760, height: 700 });

  await showList(page);
  const spills = () =>
    page
      .locator('.nw-item[data-open="true"]')
      .evaluate(item =>
        [item, ...item.querySelectorAll('*')]
          .filter(
            each =>
              each.clientWidth > 0 && each.scrollWidth > each.clientWidth + 1,
          )
          .map(each => each.textContent),
      );
  for (const [title, words] of [
    ['Fares for the China trip', fact],
    ['Pick a route', detail],
  ] as const) {
    const row = page.getByRole('button', { name: new RegExp(`^${title}`) });
    if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
    await expect(page.getByText(words)).toBeVisible();
    if (shots)
      await page.screenshot({ path: `${shots}/long-${words.length}.png` });
    expect(await spills()).toEqual([]);
    // Sentences read under their names, from the left, and so do their neighbors.
    if (words === fact)
      for (const each of await page
        .locator('.nw-item[data-open="true"] .nw-fact')
        .all()) {
        const [name, value] = await each.locator('> *').evaluateAll(parts =>
          parts.map(part => {
            const { left, top, bottom } = part.getBoundingClientRect();
            const { textAlign } = getComputedStyle(part);
            return { left, top, bottom, textAlign };
          }),
        );
        expect(value?.left).toBe(name?.left);
        expect(value?.top).toBeGreaterThanOrEqual(name?.bottom ?? Infinity);
        expect(value?.textAlign).not.toBe('right');
      }
  }
});

test('an email with a long subject shows all of it once opened', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  const subject =
    'Your order of two trail tents, four sleeping mats and a camping stove has left our warehouse and arrives on Friday';
  for (const email of night.mail.inbox) email.subject = subject;
  night.model.script(
    'Mailroom',
    [{ call: 'archive_email', args: { ids: ['2', '3'] } }],
    'Done.',
  );
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();
  const page = await open();
  await page.setViewportSize({ width: 760, height: 700 });
  await showList(page);
  const row = page.locator('.nw-batch-row button').first();
  await expect(row.getByRole('time')).toHaveText(
    /^Mon, Dec 28(, 2026)?, 7:00\sAM$/,
  );
  const hidden = () =>
    row
      .locator('.nw-line')
      .first()
      .evaluate(line => line.scrollWidth - line.clientWidth);
  expect(await hidden()).toBeGreaterThan(1);
  await row.click();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  expect(await hidden()).toBeLessThanOrEqual(1);
  if (shots) await page.screenshot({ path: `${shots}/long-subject.png` });
});

test('a next step sends those very words', async ({ night, open }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.script(
    'Main',
    [
      {
        call: 'offer_next_steps',
        args: { message: 'Look up their prices', ideas: ['Draft the email'] },
      },
    ],
    'They’ll ask about price.',
    'Here it is.',
  );
  const page = await open();
  await page.getByRole('textbox', { name: 'Message' }).fill('What’s next?');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Draft the email' }).click();
  await expect(page.getByText('Here it is.')).toBeVisible();
  await expect(page.locator('.mine').last()).toHaveText('Draft the email');
  await expect(page.getByRole('group', { name: 'Next steps' })).toBeHidden();
});

test('Tab fills in the message the agent suggests, and Enter sends it', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  const suggestion = 'Okay, look into the 9:40 on Alaska';
  night.model.script(
    'Main',
    [{ call: 'offer_next_steps', args: { message: suggestion } }],
    'The 9:40 on Alaska is the cheapest.',
    'It has two seats left.',
  );
  const page = await open();
  const message = page.getByRole('textbox', { name: 'Message' });
  const hint = page.getByText('Tab to fill in');
  await expect(message).toHaveAttribute('placeholder', 'Message Main');
  await expect(hint).toBeHidden();
  await message.fill('Find me a flight to Seattle');
  await message.press('Enter');
  await expect(message).toHaveAttribute('placeholder', suggestion);
  await expect(message).toHaveValue('');
  await expect(message).toHaveAccessibleDescription('Tab to fill in');
  if (process.env.SCREENS)
    await page.screenshot({ path: `${process.env.SCREENS}/suggestion.png` });

  // What the user types is theirs, and Tab moves on as usual.
  await message.fill('Never mind');
  await expect(hint).toBeHidden();
  await message.press('Tab');
  await expect(message).toHaveValue('Never mind');
  await expect(message).not.toBeFocused();

  await message.fill('');
  await message.press('Shift+Tab');
  await expect(message).toHaveValue('');
  await expect(message).not.toBeFocused();

  await message.press('Tab');
  await expect(message).toHaveValue(suggestion);
  await expect(message).toBeFocused();
  // Filling it in sends nothing yet.
  await expect(page.locator('.mine').last()).toHaveText(
    'Find me a flight to Seattle',
  );
  await message.press('Enter');
  await expect(page.getByText('It has two seats left.')).toBeVisible();
  await expect(page.locator('.mine').last()).toHaveText(suggestion);
  await expect(message).toHaveAttribute('placeholder', 'Message Main');
});

test('every email item can be read, acted on, and followed up', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  const digest = night.mail.inbox.find(({ id }) => id === '2');
  if (!digest) throw new Error('Missing digest fixture');
  digest.messageId = 'digest@figma.example';
  const about = (title: string, email: string, more = {}) => ({
    call: 'tell_user',
    args: {
      title,
      reason:
        'The parcel company says that it left the package at your front door this afternoon',
      topic: title,
      emails: [email],
      ...more,
    },
  });
  night.model.script(
    'Mailroom',
    [
      about('Your package is at the door', '3', {
        offer: {
          label: 'Find the order',
          does: 'look for the order in your email and tell you what is in it.',
        },
      }),
      about('Figma sent a digest', '2'),
      {
        call: 'reply_email',
        args: {
          replies: [{ id: '1', body: 'Thursday works.' }],
          title: 'Reply to Priya',
        },
      },
    ],
    'Done.',
  );
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();
  const page = await open();

  // A reply can be read against the email it answers, or archived instead.
  await expect(page.getByRole('button', { name: 'Send reply' })).toBeVisible();
  const answered = page.getByRole('button', { name: /^Design review/ });
  await expect(answered.getByRole('time')).toHaveText(
    /^Mon, Dec 28(, 2026)?, 8:00\sAM$/,
  );
  await answered.click();
  await expect(page.getByText('Does Thursday at 2:00 work')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/77-reply.png` });
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await showHandled(page);
  const reply = page.getByRole('button', { name: /^Reply to Priya/ });
  await expect(reply).toContainText('Archived');
  expect(night.mail.sent).toEqual([]);
  await expect(page.getByRole('button', { name: /^Delivered/ })).toBeVisible();
  await reply.press('Enter');
  await expect(reply).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('Draft to Priya Raman')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send reply' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Design review/ }).click();
  await expect(page.getByText('Does Thursday at 2:00 work')).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Find in Gmail' }),
  ).toHaveAttribute('href', /#search\/subject%3A%22Design%20review%22$/);

  await page
    .getByRole('button', { name: /^Your package is at the door/ })
    .click();
  await page.getByRole('button', { name: /^Delivered/ }).click();
  await expect(page.getByText('Left at the front door')).toBeVisible();
  await expect(
    page.getByText('Mailroom will look for the order'),
  ).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/78-email.png` });
  const paused = night.model.pause();
  night.model.script('Mailroom', 'It’s the **running shoes** from Monday.');
  await page.getByRole('button', { name: 'Find the order' }).click();
  await paused.reached;
  await expect(page.getByText('Mailroom is on it.')).toBeVisible();
  paused.open();
  await expect(
    page.locator('strong', { hasText: 'running shoes' }),
  ).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/79-answer.png` });

  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Nothing else needs you',
  );
  const archived = page.getByRole('button', { name: /^Figma sent a digest/ });
  await expect(archived).toContainText('Archived');
  await archived.click();
  const card = page.locator('.nw-item').filter({ has: archived });
  await expect(
    card.getByRole('button', { name: 'Archive', exact: true }),
  ).toHaveCount(0);
  await card.getByRole('button', { name: /^Your weekly digest/ }).click();
  await expect(
    card.getByText('4 files were updated in your team this week.'),
  ).toBeVisible();
  await expect(
    card.getByRole('link', { name: 'Find in Gmail' }),
  ).toHaveAttribute('href', /#search\/rfc822msgid%3Adigest%40figma\.example$/);
  expect(night.mail.archived.map(({ id }) => id)).toEqual(['1', '2']);
});
