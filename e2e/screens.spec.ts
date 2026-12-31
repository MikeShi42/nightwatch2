import type { Harness } from '@nightwatch/testkit';
import { agentSettings, expect, test } from './app.ts';

// Pictures for people to compare with the design. Not a check.
const folder = process.env.SCREENS;
test.skip(!folder, 'Set SCREENS to a folder to take pictures.');

const work: Parameters<Harness['model']['script']>[1][] = [
  [{ call: 'list_new_email' }],
  [{ call: 'read_email', args: { ids: ['1'] } }],
  [
    {
      call: 'reply_email',
      args: {
        replies: [
          {
            id: '1',
            body: 'Hi Priya, Thursday at 2:00 works for me. I’ll bring the updated onboarding flow.',
          },
        ],
        title: 'Reply to Priya about Thursday',
        reason: 'You’re free at 2:00',
      },
    },
    {
      call: 'archive_email',
      args: { ids: ['2', '3'], reason: 'None from a person' },
    },
  ],
  'Went through 3 emails. Nothing else needs you.',
];

test('first run', async ({ night, open }) => {
  const page = await open();
  const shot = (name: string) =>
    page.screenshot({ path: `${folder}/${name}.png` });
  await page.getByRole('button', { name: 'Download Big model' }).waitFor();
  await shot('1-model');
  await page.getByRole('button', { name: /Use a model you already/ }).click();
  await page.getByRole('button', { name: 'Use Test model' }).click();
  await page.getByRole('button', { name: 'Clear my inbox' }).waitFor();
  await shot('2-job');
  await page.getByRole('button', { name: 'Clear my inbox' }).click();
  await page
    .getByRole('group', { name: 'Gmail' })
    .getByRole('button', { name: 'Connect' })
    .click();
  await shot('3-connect');
  await page
    .getByRole('textbox', { name: 'Your Gmail address' })
    .fill('maya@fernhill.example');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Run it once' }).waitFor();
  await shot('4-agent');
  night.model.script('Mailroom', ...work);
  const paused = night.model.pause();
  await page.getByRole('button', { name: 'Run it once' }).click();
  await paused.reached;
  await page.getByRole('button', { name: 'Stop' }).first().waitFor();
  await shot('5-running');
  paused.open();
  await page.getByText('From now on Mailroom').waitFor();
  await shot('6-check');
  await page.getByRole('button', { name: 'Open Mailroom' }).first().click();
  await page.getByRole('button', { name: 'Send reply' }).waitFor();
  await shot('7-after');
});

test('morning', async ({ night, open }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.system.idle = 3600;
  night.model.script('Mailroom', ...work);
  night.model.script('Main', [
    {
      call: 'publish_list',
      args: {
        summary:
          'Mailroom went through 3 emails overnight. Priya is the only one waiting on you.',
        needs_you: ['reply:1', 'archive-email'],
      },
    },
  ]);
  night.clock.advanceTo('2026-12-28T22:01:00-08:00');
  await night.daemon.idle();
  const page = await open();
  const shot = (name: string) =>
    page.screenshot({ path: `${folder}/${name}.png` });
  await page.getByRole('button', { name: 'Send reply' }).waitFor();
  await shot('8-morning');
  await page.keyboard.press('j');
  await shot('9-archive');
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await page.getByRole('button', { name: /^Worked/ }).click();
  await shot('10-inbox');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: 'Test model' }).waitFor();
  await shot('11-settings');
  night.model.script(
    'Main',
    'You have a design review on **Thursday at 2:00**.\n\n| Day | What |\n|---|---|\n| Thu | Design review |',
  );
  await page.getByRole('button', { name: 'Main' }).click();
  await page
    .getByRole('textbox', { name: 'Message' })
    .fill('What’s on Thursday?');
  await page.keyboard.press('Enter');
  await page.getByRole('table').waitFor();
  await shot('12-chat');
});

test('asleep', async ({ night, open }) => {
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
  await page.getByRole('button', { name: 'Run now' }).waitFor();
  await page.screenshot({ path: `${folder}/13-asleep.png` });
});

test('agent pages', async ({ night, open }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  await night.api.setMemory({
    agentId: 'inbox',
    text: '**People**\n\nPriya Raman: leads design, likes short answers.\n\n**Working notes**\n\nReceipts go to Money.',
  });
  const { agentId } = await night.api.createAgent({ job: 'Watch the bike' });
  await night.api.addTime({
    agentId,
    time: { kind: 'nightly', before: '06:00', task: 'Check the price' },
  });
  await night.api.addTime({
    agentId,
    time: {
      kind: 'once',
      date: '2026-12-29',
      time: '16:00',
      task: 'Check the sale',
    },
  });
  const page = await open();
  const shot = (name: string) =>
    page.screenshot({ path: `${folder}/${name}.png` });
  await page.getByRole('button', { name: 'Watch the bike' }).click();
  await page.getByRole('button', { name: 'Run it once' }).waitFor();
  await shot('20-new-agent');
  await agentSettings(page, 'General');
  await page.getByRole('button', { name: 'Add a time' }).click();
  await page.getByRole('combobox', { name: 'How often' }).selectOption('Once');
  await shot('21-instructions');
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await agentSettings(page, 'Memory');
  await page.getByText('Priya Raman').waitFor();
  await page.getByRole('button', { name: 'Create a new agent' }).click();
  await shot('22-memory-and-new');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await agentSettings(page, 'Skills');
  await page.getByRole('switch', { name: 'Email triage' }).waitFor();
  await shot('23-agent-skills');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Skills' }).click();
  await page.getByRole('button', { name: 'Email triage' }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).waitFor();
  await shot('24-skills');
  await page.getByRole('button', { name: 'New skill' }).click();
  await shot('25-new-skill');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page
    .getByRole('button', { name: 'Add a folder' })
    .scrollIntoViewIfNeeded();
  await shot('26-skill-folders');
});

test('permissions', async ({ night, open }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.script(
    'Mailroom',
    [
      {
        call: 'reply_email',
        args: { replies: [{ id: '1', body: 'Thursday works.' }] },
      },
      {
        call: 'ask_for_access',
        args: { action: 'gmail.email_new', why: 'The venue is new to you' },
      },
    ],
    'Done.',
  );
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();
  const page = await open();
  const shot = (name: string) =>
    page.screenshot({ path: `${folder}/${name}.png` });
  await page.getByRole('button', { name: 'Send reply' }).click();
  await page.getByRole('radio').first().waitFor();
  await shot('30-next-time');
  await page.getByRole('button', { name: 'Allow', exact: true }).click();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await agentSettings(page, 'Permissions');
  await page
    .getByRole('button', { name: /^Non-reversible/ })
    .first()
    .click();
  await shot('31-permissions');
  await page.getByRole('button', { name: 'Main' }).click();
  await agentSettings(page, 'Permissions');
  await page.getByText('Your agents', { exact: true }).waitFor();
  await shot('32-main-permissions');
});

test('accounts and email', async ({ night, open }) => {
  const digest = night.mail.inbox.find(({ id }) => id === '2');
  if (digest)
    digest.html =
      '<div style="font-family:Georgia;padding:16px;background:#f4f0ff"><h2>Your week in Figma</h2><p>4 files were updated in your team.</p><img src="https://figma.example/a.png" width="80" height="40"><p><a href="https://figma.example">See what changed</a></p></div>';
  await night.setUpInbox();
  await night.connectCalendar();
  await night.api.finishSetup();
  await night.api.switchConnection({
    agentId: 'inbox',
    connection: 'calendar',
    on: true,
  });
  night.model.script(
    'Mailroom',
    [
      { call: 'archive_email', args: { ids: ['2', '3'] } },
      {
        call: 'move_event',
        args: {
          id: 'review',
          start: '2026-12-31T16:00',
          end: '2026-12-31T17:00',
          reason: 'Priya asked for later',
        },
      },
    ],
    'Done.',
  );
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();
  const page = await open();
  const shot = (name: string) =>
    page.screenshot({ path: `${folder}/${name}.png` });
  const digestRow = page.getByRole('button', { name: /^Your weekly digest/ });
  const batch = page.getByRole('button', { name: /^Archive 2 emails/ });
  if ((await batch.getAttribute('aria-expanded')) !== 'true')
    await batch.click();
  await digestRow.click();
  await page.frameLocator('iframe').getByRole('heading').waitFor();
  await shot('40-email');
  await page.getByRole('button', { name: /^Move Design/ }).click();
  await shot('41-move');
  await page.getByRole('button', { name: 'Connections' }).click();
  await shot('42-connections');
});

test('the full list, and coming back', async ({ night, open }) => {
  await night.setUpInbox();
  await night.connectCalendar();
  await night.api.finishSetup();
  await night.api.switchConnection({
    agentId: 'inbox',
    connection: 'calendar',
    on: true,
  });
  await night.api.seen();
  night.calendar.block('School pickup', '2026-12-31T15:00', '2026-12-31T15:30');
  const file = (call: string, title: string, reason: string, more = {}) => ({
    call,
    args: { title, reason, topic: title, ...more },
  });
  night.model.script(
    'Mailroom',
    [
      file('ask_user', 'Pick a water heater quote', 'Same unit, $640 apart', {
        answers: [
          {
            name: 'Bayline Plumbing',
            detail: 'Can come Wednesday',
            value: '$2,890',
          },
          {
            name: 'Ortega and Sons',
            detail: 'Booked until January 14',
            value: '$2,250',
          },
        ],
        button: 'Accept by email',
        other_button: 'Ask for a better price',
      }),
      {
        call: 'move_event',
        args: {
          id: 'review',
          start: '2026-12-31T16:00',
          end: '2026-12-31T17:00',
          reason: 'It overlaps school pickup',
        },
      },
      file('ask_user', 'Anything to skip this week?', 'Dinners for 5 nights', {
        answers: [
          { name: 'No fish' },
          { name: 'No pasta' },
          { name: 'Nothing, go ahead' },
        ],
      }),
      file(
        'report_problem',
        'Your bank signed Money out',
        'Stops at the 26th',
        {
          fix: 'Sign in again',
        },
      ),
      file(
        'tell_user',
        'Your bike dropped to $1,180',
        'Under your $1,200 target',
        {
          facts: [
            { name: 'Last week', value: '$1,450' },
            { name: 'Left in your size', value: '2' },
          ],
          link: { label: 'Open the listing', url: 'https://bikes.example/1' },
        },
      ),
      {
        call: 'edit_instructions',
        args: {
          agent: 'inbox',
          instructions:
            'Keep the inbox down to what needs me. Draft replies, and put deadlines first.\nLeave newsletters unread.',
        },
      },
    ],
    'Done.',
  );
  await night.api.setAccess({
    agentId: 'inbox',
    connection: 'itself',
    actions: ['edit'],
    access: 'ask',
  });
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();
  night.model.script(
    'Main',
    [
      file(
        'suggest',
        'Want an agent to plan dinners?',
        'You’ve asked me for a shopping list four Sundays in a row.',
      ),
      {
        call: 'offer_next_steps',
        args: {
          message: 'Okay, pull last quarter’s prices before the call',
          ideas: ['Open the brief', 'Draft the numbers email'],
        },
      },
    ],
    'Northwind starts in 15 minutes. They’ll ask about price.',
  );
  const page = await open();
  const shot = (name: string) =>
    page.screenshot({ path: `${folder}/${name}.png` });
  await page.getByRole('button', { name: /^Your bank/ }).waitFor();
  await shot('50-problem');
  for (const [name, title] of [
    ['51-choice', /^Pick a water/],
    ['52-event', /^Move Design/],
    ['53-question', /^Anything to skip/],
    ['54-edit', /^Change Mailroom/],
    ['55-update', /^Your bike/],
  ] as const) {
    await page.getByRole('button', { name: title }).click();
    await shot(name);
  }
  await night.api.send({ agentId: 'main', text: 'What’s next?' });
  await page.getByRole('button', { name: 'Draft the numbers email' }).waitFor();
  await shot('56-next-steps');
  night.clock.sleepUntil('2027-01-02T10:00:00-08:00');
  night.model.script('Main', [
    {
      call: 'publish_list',
      args: {
        summary: 'Mailroom kept sorting your email.',
        needs_you: ['pick a water heater quote'],
      },
    },
  ]);
  await night.api.seen();
  await night.daemon.idle();
  await page.getByText('Mailroom kept sorting your email.').waitFor();
  await shot('57-back');
});

test('nav modes', async ({ night, open }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  for (const job of [
    'Read the news',
    'Plan the trip',
    'Track the price',
    'Find recipes',
    'Check the calendar',
    'Plan dinner',
    'Find piano lessons',
    'Watch the market',
    'Collect trail maps',
    'Find concert tickets',
    'Track book releases',
    'Check the train',
    'Find a house sitter',
    'Compare insurance',
    'Find a new bike',
    'Plan the garden',
    'Track packages',
    'Read the school bulletin',
    'Plan movie night',
    'Find a summer camp',
  ]) {
    await night.api.createAgent({ job });
  }
  const page = await open();
  const nav = page.getByRole('navigation', { name: 'Agents' });
  await expect(nav).toHaveAttribute('data-mode', 'list');
  await page.screenshot({ path: `${folder}/nav-list.png` });
  await nav.getByRole('button', { name: 'Show constellations' }).click();
  await page.mouse.move(300, 200);
  await expect(nav).toHaveAttribute('data-mode', 'constellations');
  await expect(nav).toHaveAttribute('data-moving', 'false');
  await expect(nav.locator('canvas')).toHaveCSS('opacity', '1');
  await page.screenshot({ path: `${folder}/nav-constellations.png` });
});
