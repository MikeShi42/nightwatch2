import { expect, test } from './app.ts';

test('the user fills in what an agent asks, from the keyboard', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.script(
    'Mailroom',
    [
      {
        call: 'ask_user',
        args: {
          title: 'A few things about Lisbon',
          reason: 'So I compare the right trips',
          topic: 'lisbon',
          fields: [
            { label: 'Budget in dollars', type: 'number' },
            { label: 'Leave on', type: 'date' },
            { label: 'Pace', type: 'choice', choices: ['Slow', 'Full days'] },
            {
              label: 'What you like',
              type: 'choices',
              choices: ['Food', 'Art', 'Beach'],
              optional: true,
            },
          ],
        },
      },
    ],
    'Asked.',
  );
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  const form = page.getByRole('form', { name: 'A few things about Lisbon' });
  const send = form.getByRole('button', { name: 'Send' });
  // Nothing goes out half filled in, and the first empty one gets the focus.
  await send.press('Enter');
  const budget = form.getByRole('spinbutton', { name: 'Budget in dollars' });
  await expect(budget).toBeFocused();
  await budget.pressSequentially('1800');
  await form.getByLabel('Leave on').fill('2027-03-02');
  await form.getByRole('combobox', { name: 'Pace' }).selectOption('Slow');
  const food = form
    .getByRole('group', { name: 'What you like' })
    .getByRole('checkbox', { name: 'Food' });
  await food.press('Space');
  await expect(food).toBeChecked();
  if (process.env.SCREENS)
    await page.screenshot({ path: `${process.env.SCREENS}/30-ask-form.png` });
  night.model.script('Mailroom', 'Thanks, comparing now.');
  await budget.press('Enter');
  await expect(form).toHaveCount(0);
  await night.daemon.idle();
  expect(night.model.turns.at(-1)?.seen).toContain('Budget in dollars: 1800');
});
