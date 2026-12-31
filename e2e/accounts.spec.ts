import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { agentSettings, expect, test } from './app.ts';

test('an email is shown as sent, but can’t run, load or go anywhere', async ({
  night,
  open,
}) => {
  // Stands in for the sender. Any request would tell them it was opened.
  const asked: string[] = [];
  const sender = createServer((request, response) => {
    asked.push(request.url ?? '');
    response.end();
  });
  await new Promise<void>(done => sender.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(sender.address() as AddressInfo).port}`;
  try {
    const digest = night.mail.inbox.find(({ id }) => id === '2');
    if (digest)
      digest.html = `<meta http-equiv="refresh" content="0;url=${url}/refresh">
        <script>document.title = 'ran'; fetch('${url}/script')</script>
        <style>@import url('${url}/style'); h1 { color: rgb(200, 0, 0) }</style>
        <h1>4 files changed</h1><img src="${url}/pixel.png" onerror="fetch('${url}/error')">
        <a href="${url}/link">Open Figma</a>`;
    await night.setUpInbox();
    await night.api.finishSetup();
    night.model.script(
      'Mailroom',
      [{ call: 'archive_email', args: { ids: ['2', '3'] } }],
      'Done.',
    );
    await night.api.runAgent({ agentId: 'inbox' });
    await night.pending();
    const page = await open();
    await page.getByRole('button', { name: /^Your weekly digest/ }).click();
    const email = page.frameLocator('iframe');
    await expect(email.getByRole('heading')).toHaveText('4 files changed');
    await expect(email.getByRole('heading')).toHaveCSS(
      'color',
      'rgb(200, 0, 0)',
    );
    await expect(page.getByText('Pictures are blocked')).toBeVisible();
    // There is room to read it, all of it in view, with nothing cut off.
    const frame = page.locator('iframe');
    await expect(frame).toBeInViewport({ ratio: 0.99 });
    expect((await frame.boundingBox())?.height).toBeGreaterThan(450);
    const cut = page.locator('.nw-batch');
    expect(await cut.evaluate(e => e.scrollHeight - e.clientHeight)).toBe(0);
    if (process.env.SCREENS)
      await page.screenshot({ path: `${process.env.SCREENS}/94-email.png` });
    await email.getByRole('link').click();
    // A later round trip through the app, so a request had time to leave.
    await page.getByRole('button', { name: /^Delivered/ }).click();
    await expect(page.getByText('Left at the front door')).toBeVisible();
    expect(asked).toEqual([]);
  } finally {
    sender.close();
  }
});

test('the calendar is connected on its own, and stays off until turned on', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  const page = await open();
  await page.getByRole('button', { name: 'Connections' }).click();
  const calendar = page.getByRole('group', { name: 'Google Calendar' });
  await calendar.getByRole('button', { name: 'Connect' }).click();
  // The address Gmail uses is filled in.
  await expect(calendar.getByRole('textbox')).toHaveValue(
    'maya@fernhill.example',
  );
  await calendar.getByRole('button', { name: 'Sign in' }).click();
  await expect(
    calendar.getByRole('button', { name: 'Google Calendar' }),
  ).toBeVisible();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  await agentSettings(page, 'Permissions');
  await expect(
    page.getByRole('switch', { name: 'Google Calendar' }),
  ).not.toBeChecked();
});
