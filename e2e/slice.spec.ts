import { emit, mark, searched, wrote, type Harness } from '@nightwatch/testkit';
import { expect, openApp, test } from './app.ts';

const shots = process.env.SCREENS;

const reply = {
  call: 'reply_email',
  args: {
    replies: [{ id: '1', body: 'Thursday at 2:00 works for me.' }],
    title: 'Reply to Priya about Thursday',
    reason: 'You’re free at 2:00',
  },
};
const archive = {
  call: 'archive_email',
  args: { ids: ['2', '3'], reason: 'None from a person' },
};
const work = [
  [{ call: 'list_new_email' }],
  [{ call: 'read_email', args: { ids: ['1'] } }],
  [reply, archive],
  'Went through 3 emails.',
];

const publish = [
  {
    call: 'publish_list',
    args: {
      summary: 'Mailroom went through 3 emails overnight.',
      needs_you: ['reply:1', 'archive-email'],
    },
  },
];

async function throughNight(night: Harness) {
  night.system.idle = 3600;
  night.model.script('Mailroom', ...work);
  night.model.script('Main', publish, 'Done.');
  night.clock.advanceTo('2026-12-28T22:01:00-08:00');
  await night.daemon.idle();
}

test('from first open to a first approved action', async ({ night, open }) => {
  const page = await open();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Where should your agents think?',
  );
  await page.getByRole('button', { name: /Use a model you already/ }).click();
  await page.getByRole('button', { name: 'Use Test model' }).click();
  await page.getByRole('button', { name: 'Clear my inbox' }).click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeDisabled();
  await page
    .getByRole('group', { name: 'Gmail' })
    .getByRole('button', { name: 'Connect' })
    .click();
  await page
    .getByRole('textbox', { name: 'Your Gmail address' })
    .fill('maya@fernhill.example');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('region', { name: 'Mailroom' })).toContainText(
    'Overnight, before 6 am',
  );

  night.model.script('Mailroom', ...work);
  const listed = night.model.pause();
  await page.getByRole('button', { name: 'Run it once' }).click();
  await listed.reached;
  await expect(page.getByText('Mailroom is running.')).toBeVisible();
  // The work is the news, not what it takes.
  await expect(page.getByText(/tokens/)).toBeHidden();
  listed.open();

  await expect(page.getByText('Mailroom went through 3 emails.')).toBeVisible();
  await page.getByRole('button', { name: 'Send reply' }).click();
  await expect(
    page.getByRole('button', { name: /^Reply to Priya/ }),
  ).toContainText('Sent');
  expect(night.mail.sent.map(({ body }) => body)).toEqual([
    'Thursday at 2:00 works for me.',
  ]);

  // It was going to run every night anyway, and nothing that was said is gone.
  await expect(page.getByText('From now on Mailroom does this')).toBeVisible();
  await expect(page.getByText('Archive 2 emails')).toBeVisible();
  await expect(page.getByText('Hi, I’m Main.')).toBeVisible();
  await expect(page.locator('.mine')).toHaveText([
    'Clear my inbox',
    'Run it once',
  ]);
  await expect(page.getByText('I need to see your Gmail')).toBeVisible();

  // The agent's own chat has the same things to answer.
  await page.getByRole('button', { name: 'Open Mailroom' }).first().click();
  await expect(page.getByRole('button', { name: /^Archive 2/ })).toHaveCount(2);
  await expect(page.getByRole('tab', { name: 'Settings' })).toBeVisible();

  // The name at the top is the way home.
  await page.getByRole('button', { name: 'Nightwatch', exact: true }).click();
  await expect(page.getByText('Hi, I’m Main.')).toBeVisible();
});

test('changing your mind in setup goes on with the conversation', async ({
  night,
  open,
}) => {
  await night.api.chooseModel({ provider: 'ollama', id: 'test-model' });
  const page = await open();
  await page.getByRole('button', { name: 'Clear my inbox' }).click();
  await page.getByRole('button', { name: 'Pick something else' }).click();
  await expect(page.getByText('I need to see your Gmail')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/80-changed-mind.png` });
  await page.getByRole('button', { name: /Catch price drops/ }).click();
  await expect(page.locator('.mine')).toHaveText([
    'Clear my inbox',
    'Pick something else',
    'Catch price drops',
  ]);
  await expect(page.getByText('I need to see your Gmail')).toBeVisible();
});

test('an agent opens at its latest, also after its settings', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  // Runs only, so the user never said anything here.
  const long = Array.from({ length: 80 }, (_, n) => `Line ${n}.`).join('\n\n');
  night.model.script('Mailroom', `${long}\n\nThe very last line.`);
  await night.api.runAgent({ agentId: 'inbox' });
  await night.daemon.idle();
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  const last = page.getByText('The very last line.');
  await expect(last).toBeInViewport();
  await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(page.getByRole('tab', { name: 'General' })).toBeInViewport();
  await page.getByRole('tab', { name: 'Chat' }).click();
  await expect(last).toBeInViewport();
});

test('the conversation from setup folds away once there is a list', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  await throughNight(night);
  const page = await open();
  await expect(page.getByText('Hi, I’m Main.')).toBeHidden();
  await page.getByRole('button', { name: 'How we set this up' }).click();
  await expect(page.getByText('Hi, I’m Main.')).toBeVisible();
  await expect(page.locator('.mine').last()).toHaveText('Wait for tonight');
});

test('look, edit and approve, with the keyboard', async ({ night, open }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  await throughNight(night);
  const page = await open();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Two things need you',
  );
  await expect(
    page.getByText('Mailroom went through 3 emails overnight.'),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Edit' }).click();
  await page
    .getByRole('textbox', { name: 'Message to Priya Raman' })
    .fill('See you then.');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.keyboard.press('e');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'One thing needs you',
  );
  expect(night.mail.sent.map(({ body }) => body)).toEqual(['See you then.']);

  await page
    .getByRole('checkbox', { name: 'Include Your weekly digest' })
    .uncheck();
  await page.keyboard.press('e');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Nothing else needs you',
  );
  expect(night.mail.archived.map(({ id }) => id)).toEqual(['3']);
  await page
    .getByRole('button', { name: /^Reply to Priya about Thursday/ })
    .click();
  await expect(page.getByText('See you then.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send reply' })).toHaveCount(0);

  await page.getByRole('button', { name: /^Archive 2 emails/ }).click();
  await expect(
    page.getByRole('button', { name: /Your weekly digest.*Skipped/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: 'Include Your weekly digest' }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: /Delivered: your package.*Archived/ })
    .click();
  await expect(
    page.getByText('Left at the front door at 2:14 pm.'),
  ).toBeVisible();
});

test('work goes on with the app closed, and approvals survive a restart', async ({
  night,
}) => {
  await night.setUpInbox();
  const first = await openApp(night.options);
  await first.page.getByRole('button', { name: 'Wait for tonight' }).click();
  await expect(first.page.getByRole('heading', { level: 1 })).toHaveText(
    'All set for tonight',
  );
  await first.close();

  await throughNight(night);
  await night.restart();

  const morning = await openApp(night.options);
  await expect(morning.page.getByRole('heading', { level: 1 })).toHaveText(
    'Two things need you',
  );
  await morning.page.getByRole('button', { name: 'Send reply' }).click();
  await expect(morning.page.getByRole('heading', { level: 1 })).toHaveText(
    'One thing needs you',
  );
  expect(night.mail.sent).toHaveLength(1);
  await morning.close();
});

test('a night asleep is explained, and can be made up', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  await night.daemon.idle();
  night.system.sleeps = [
    {
      start: Date.parse('2026-12-28T23:04:00-08:00'),
      end: Date.parse('2026-12-29T07:42:00-08:00'),
      lidClosed: true,
    },
  ];
  night.clock.sleepUntil('2026-12-29T07:42:00-08:00');
  night.clock.advance(60_000);
  const page = await open();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Nothing ran last night',
  );
  await expect(
    page.getByText('asleep from 11:04 pm to 7:42 am, with the lid closed'),
  ).toBeVisible();
  const finish = Promise.withResolvers<string>();
  night.model.script('Mailroom', ...work.slice(0, -1), () => finish.promise);
  night.model.script('Main', publish, 'Done.');
  await page.getByRole('button', { name: 'Run now' }).click();
  // What it finds shows up while it works, under the same one title.
  await expect(
    page.getByRole('button', { name: /Reply to Priya/ }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Nothing ran last night',
  );
  finish.resolve('Done.');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Two things need you',
  );
});

test('chat streams, renders Markdown, and shows the work behind it', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.script(
    'Mailroom',
    [{ call: 'search_email', args: { words: 'Priya' } }],
    'Priya asked about **Thursday**.',
  );
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await page
    .getByRole('textbox', { name: 'Message' })
    .fill('What did Priya want?');
  await page.keyboard.press('Enter');
  await expect(page.locator('strong', { hasText: 'Thursday' })).toBeVisible();
  await page.getByRole('button', { name: /^Worked/ }).click();
  await page.getByRole('button', { name: /^Searched for/ }).click();
  await expect(page.getByText('Design review')).toBeVisible();
});

test('sources ChatGPT cites are links that open in the browser', async ({
  night,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  await night.api.setAccess({
    agentId: 'inbox',
    connection: 'web',
    actions: ['search'],
    access: 'allow',
  });
  await night.api.signInToChatGpt();
  night.model.signIn.resolve();
  await night.daemon.idle();
  await night.api.chooseModel({ provider: 'chatgpt', id: 'gpt-6.2-sol' });
  const cite = mark('turn1search0');
  const text = `The tent is $199. ${cite}\n\nIt ships free.`;
  const shop = 'https://www.shop.example/tent?utm_source=openai';
  night.model.inspectRequest = async (options, model) => {
    await emit(options, model, 'resp_1', [
      searched('ws_1', 'two person tent', ['https://www.shop.example/tent']),
      wrote(text, [
        { url: shop, over: cite },
        { url: 'https://reviews.example/tent', over: 'It ships free.' },
      ]),
    ]);
    return 'resp_1';
  };
  night.model.script('Mailroom', text);
  await night.api.send({ agentId: 'inbox', text: 'How much is the tent?' });
  await night.daemon.idle();

  const app = await openApp(night.options);
  const { electron, page } = app;
  try {
    await page.getByRole('button', { name: 'Mailroom' }).first().click();
    await expect(page.getByText('The tent is $199.')).toHaveText(
      'The tent is $199. (shop.example)',
    );
    await expect(page.getByText('Sources:')).toHaveText(
      'Sources: reviews.example',
    );
    const link = page.getByRole('link', { name: 'shop.example' });
    await expect(link).toHaveAttribute('href', shop);
    if (shots) await page.screenshot({ path: `${shots}/89-sources.png` });
    await electron.evaluate(({ shell }) => {
      Object.assign(shell, {
        openExternal(url: string) {
          process.env.OPENED = url;
          return Promise.resolve();
        },
      });
    });
    await link.click();
    await expect
      .poll(() => electron.evaluate(() => process.env.OPENED))
      .toBe(shop);
  } finally {
    await app.close();
  }
});

test('once Main is asked something else, open items move to their agent', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.script('Mailroom', ...work);
  night.model.script('Main', publish, 'Done.');
  night.system.idle = 3600;
  night.clock.advanceTo('2026-12-28T22:01:00-08:00');
  await night.daemon.idle();
  night.clock.advanceTo('2026-12-28T22:02:00-08:00');
  const page = await open();
  const archiveRow = page.getByRole('button', { name: /^Archive 2 emails/ });
  await archiveRow.click();
  await page.getByRole('button', { name: 'Archive 2', exact: true }).click();
  await expect(archiveRow).toContainText('2 archived');
  await page.getByLabel('Message').fill('What’s on Thursday?');
  await page.getByLabel('Message').press('Enter');
  const moveToMailroom = page.getByRole('button', {
    name: 'Reply to Priya about Thursday Now in Mailroom',
  });
  await expect(moveToMailroom).toBeVisible();
  await archiveRow.click();
  await expect(
    page.getByRole('button', { name: /Your weekly digest.*Archived/ }),
  ).toBeVisible();
  const dot = page.getByRole('img', { name: 'Something to read' });
  await expect(dot).toBeVisible();
  await moveToMailroom.click();
  await expect(page.getByRole('button', { name: 'Send reply' })).toBeVisible();
  await expect(dot).toBeHidden();
});

test('reset runs setup again and keeps Gmail', async ({ night, open }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  const page = await open();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'General' }).click();
  await page.getByRole('button', { name: 'Reset setup' }).click();
  await page.getByRole('button', { name: 'Clear it all' }).click();
  await page.getByRole('button', { name: /Use a model you already/ }).click();
  await page.getByRole('button', { name: 'Use Test model' }).click();
  await page.getByRole('button', { name: 'Clear my inbox' }).click();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
});

test('a problem is shown until it goes away', async ({ night, open }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.unavailable = 'Ollama isn’t running. Open it, then try again.';
  await night.restart();
  const page = await open();
  const problem = page.getByRole('region', {
    name: 'The model isn’t available',
  });
  await expect(problem).toContainText('Open it, then try again.');
  night.model.unavailable = null;
  await page.getByRole('textbox', { name: 'Message' }).fill('Are you there?');
  await page.keyboard.press('Enter');
  await expect(page.getByText('OK.', { exact: true })).toBeVisible();
  await expect(problem).toBeHidden();
});

test('Main and the agent show the same items in the same order', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  const page = await open();
  const tell = {
    call: 'tell_user',
    args: {
      title: 'Your parcel is at the door',
      reason: 'It came this afternoon',
      topic: 'parcel',
      emails: ['2'],
    },
  };
  // What only informs is filed first, and still comes last.
  night.model.script('Mailroom', [tell, archive, reply], 'Done.');
  await page.getByRole('button', { name: 'Run it once' }).click();
  const list = page.locator('.sections');
  const order = ['Needs you', 'Archive', 'Reply to Priya', 'Good to know'];
  const inOrder = new RegExp([...order, 'Your parcel'].join('[^]*'));
  await expect(list).toHaveText(inOrder);
  if (shots) await page.screenshot({ path: `${shots}/85-same-main.png` });
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await expect(list).toHaveText(inOrder);
  if (shots) await page.screenshot({ path: `${shots}/86-same-agent.png` });
});

test('results of a run asked for in the chat come below what was said', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.script('Mailroom', [archive], 'One to archive.');
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();
  const page = await open();
  const old = page.getByRole('button', { name: /^Archive \d email/ }).first();
  await expect(old).toBeVisible();

  night.model.script(
    'Main',
    [{ call: 'run_agent', args: { agent: 'inbox' } }],
    'Mailroom is off.',
    'Mailroom finished. Priya is waiting.',
  );
  night.model.script('Mailroom', [reply], 'Priya is waiting.');
  await page.getByLabel('Message').fill('Run Mailroom again');
  await page.getByLabel('Message').press('Enter');
  const send = page.getByRole('button', { name: 'Send reply' });
  // It is open, in view, and below what Main said.
  await expect(send).toBeInViewport();
  const top = async (at: typeof send) => (await at.boundingBox())?.y ?? 0;
  const said = page.getByText('Mailroom is off.');
  await expect(said).toBeVisible();
  expect(await top(send)).toBeGreaterThan(await top(said));
  expect(await top(old)).toBeLessThan(await top(said));
  await expect(
    page.getByText('Mailroom finished. Priya is waiting.'),
  ).toBeVisible();
  if (process.env.SCREENS)
    await page.screenshot({ path: `${process.env.SCREENS}/96-results.png` });

  // What is said next goes below them.
  night.model.script('Main', 'You’re welcome.');
  await page.getByLabel('Message').fill('Thanks');
  await page.getByLabel('Message').press('Enter');
  const last = page.getByText('You’re welcome.');
  await expect(last).toBeVisible();
  expect(await top(last)).toBeGreaterThan(await top(send));

  // A key answers the one that is open, and nothing else.
  await page.getByText('Thanks', { exact: true }).click();
  await page.keyboard.press('x');
  await expect(send).toBeHidden();
  const waiting = await night.pending();
  expect(waiting.map(({ topic }) => topic)).toEqual(['archive-email']);

  // In Mailroom's own chat, a reply isn't above older things either.
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  night.model.script('Mailroom', 'All good here.');
  await page.getByLabel('Message').fill('How is it going?');
  await page.getByLabel('Message').press('Enter');
  const answer = page.getByText('All good here.');
  await expect(answer).toBeVisible();
  expect(await top(answer)).toBeGreaterThan(await top(old));
});
