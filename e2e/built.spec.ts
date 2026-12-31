import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createServer as createTcpServer } from 'node:net';
import { connectToDaemon } from '@nightwatch/daemon/client';
import { sockets } from '@nightwatch/daemon/paths';
import type { Harness, Reply } from '@nightwatch/testkit';
import type { Page } from '@playwright/test';
import { agentSettings, expect, test } from './app.ts';

const shots = process.env.SCREENS;
type Calls = Exclude<Reply, string>;

async function ready(night: Harness) {
  await night.setUpInbox();
  await night.api.finishSetup();
}

const report = (code: string): Calls => [
  {
    call: 'build_component',
    args: {
      name: 'MonthReport',
      about: 'Spending by kind',
      inputs: [
        {
          name: 'rows',
          kind: 'rows',
          columns: [
            { name: 'name', kind: 'text' },
            { name: 'value', kind: 'number' },
            { name: 'plan', kind: 'number', optional: true },
            { name: 'label', kind: 'text', optional: true },
            { name: 'note', kind: 'text', optional: true },
          ],
        },
      ],
      code,
      example: { rows: [{ name: 'Dining', value: 1 }] },
    },
  },
];
const show = (extra: { on_list?: boolean } = {}): Calls => [
  {
    call: 'show_page',
    args: {
      name: 'December report',
      headline: 'You’re $96 ahead so far',
      summary: 'Through December 26. Dining went over; the rest is under.',
      parts: [
        {
          component: 'MonthReport',
          params: {
            rows: [
              {
                name: 'Dining',
                value: 539,
                plan: 327,
                label: '$539',
                note: '$212 over',
              },
              {
                name: 'Groceries',
                value: 612,
                plan: 650,
                label: '$612',
                note: '$38 under',
              },
              {
                name: 'Home',
                value: 241,
                plan: 300,
                label: '$241',
                note: '$59 under',
              },
            ],
          },
        },
        'Four delivery orders came to $148, all on weeknights.',
      ],
      buttons: ['Warn me at $300 next month', 'Raise dining to $450'],
      from: '3 months of receipts',
      ...extra,
    },
  },
];

test('a report on the list opens, changes on request, and can go back', async ({
  night,
  open,
}) => {
  await ready(night);
  const look = (words: string) =>
    report(
      `function MonthReport({ rows }) { return <div><p>${words}</p><Bars title="Spent this month" legend="your plan" rows={rows} /></div>; }`,
    );
  night.model.script(
    'Mailroom',
    look('A pie chart'),
    show({ on_list: true }),
    'Done.',
  );
  await night.api.send({ agentId: 'inbox', text: 'How was December?' });
  await night.daemon.idle();
  const page = await open();
  await expect(
    page.frameLocator('iframe').getByText('Groceries'),
  ).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/70-page-item.png` });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  const card = page.getByRole('region', { name: 'You’re $96 ahead so far' });
  await expect(
    card.frameLocator('iframe').getByText('A pie chart'),
  ).toBeVisible();

  night.model.script('Mailroom', look('Just bars'), show(), 'Changed.');
  await page.getByLabel('Message').fill('Drop the pie chart.');
  await page.getByLabel('Message').press('Enter');
  await expect(card).toHaveCount(2);
  const latest = card.last().frameLocator('iframe');
  await expect(latest.getByText('Just bars')).toBeVisible();
  await expect(latest.getByText('$212 over')).toBeVisible();
  // The chat follows the page down as it takes its height.
  await expect(page.getByText('Changed.', { exact: true })).toBeInViewport();
  if (shots) await page.screenshot({ path: `${shots}/71-page.png` });

  await page.getByRole('button', { name: 'Earlier versions' }).last().click();
  const looks = page.getByRole('group', { name: 'Earlier versions' });
  await looks.getByRole('button').last().click();
  await expect(latest.getByText('A pie chart')).toBeVisible();
  await looks.getByRole('button', { name: 'Use this one' }).click();
  await expect(looks).toBeHidden();
  await expect(latest.getByText('A pie chart')).toBeVisible();

  night.model.script('Mailroom', 'Raised it.');
  await card
    .last()
    .getByRole('button', { name: 'Raise dining to $450' })
    .click();
  await expect(page.getByText('Raised it.')).toBeVisible();
});

test('words on a page are drawn by the app, so their links open', async ({
  night,
  open,
}) => {
  await ready(night);
  const stats = (name: string) => ({
    component: 'Stats',
    params: { items: [{ name, value: 1 }] },
  });
  night.model.script(
    'Mailroom',
    [
      {
        call: 'show_page',
        args: {
          name: 'Flights',
          headline: 'Fly into Shanghai',
          parts: [
            '## Fares\n\nFrom $2,014, says [Cathay](https://cathay.example/fares).',
            stats('Stops'),
            stats('Bags'),
            '![Map](https://cathay.example/map.png)\n\n[Run](javascript:alert(1)) <b>raw</b>',
            stats('Hours'),
          ],
          on_list: true,
        },
      },
    ],
    'Done.',
  );
  await night.api.send({ agentId: 'inbox', text: 'Which flight?' });
  await night.daemon.idle();
  const page = await open();
  // On the list it is only a look, with nothing in it to press.
  await expect(page.getByText('From $2,014')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cathay' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open', exact: true }).click();

  const card = page.getByRole('region', { name: 'Fly into Shanghai' });
  const link = card.getByRole('link', { name: 'Cathay' });
  await expect(link).toHaveAttribute('href', 'https://cathay.example/fares');
  await expect(link).toHaveAttribute('target', '_blank');
  // Components side by side share a frame. Words between them don't.
  await expect(card.locator('iframe')).toHaveCount(2);
  const frames = card.locator('iframe');
  await expect(frames.first().contentFrame().getByText('Bags')).toBeVisible();
  await expect(frames.last().contentFrame().getByText('Hours')).toBeVisible();
  // Everything keeps the order the agent gave it.
  expect(
    await card
      .locator('.page-parts > *')
      .evaluateAll(all => all.map(({ tagName }) => tagName)),
  ).toEqual(['DIV', 'IFRAME', 'DIV', 'IFRAME']);
  // Nothing loads, and nothing runs.
  await expect(card.locator('img, b')).toHaveCount(0);
  await expect(card.locator('a[href^="javascript"]')).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/80-page-links.png` });
});

const row = (page: Page) =>
  page.getByRole('button', { name: /^December report/ });
const goodToKnow = (page: Page) =>
  page.getByRole('heading', { name: 'Good to know' });
const reportTitle = (page: Page) =>
  page
    .getByRole('region', { name: 'You’re $96 ahead so far' })
    .getByRole('heading');
/** Long enough to push the report out of view. */
const long = Array.from({ length: 60 }, (_, at) => `Line ${at + 1}.`).join(
  '\n\n',
);
const bars = report(
  'function MonthReport({ rows }) { return <Bars title="Spent this month" legend="your plan" rows={rows} />; }',
);

test('a report alone is not listed again under itself, and opens from Main', async ({
  night,
  open,
}) => {
  await ready(night);
  night.model.script('Mailroom', bars, show({ on_list: true }), long);
  await night.api.send({ agentId: 'inbox', text: 'How was December?' });
  await night.daemon.idle();
  const page = await open();
  await expect(row(page)).toBeVisible();
  await expect(goodToKnow(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(reportTitle(page)).toBeInViewport();
  await expect(
    page.frameLocator('iframe').getByText('Groceries'),
  ).toBeVisible();
  await expect(reportTitle(page)).toBeInViewport();
  await expect(page.getByText('Line 60.')).not.toBeInViewport();
  await expect(row(page)).toHaveCount(0);
  await expect(goodToKnow(page)).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/76-page-alone.png` });
});

test('a report among several things is listed, and Open goes up to it', async ({
  night,
  open,
}) => {
  await ready(night);
  night.model.script(
    'Mailroom',
    bars,
    show({ on_list: true }),
    [
      {
        call: 'tell_user',
        args: {
          title: 'Rent is due',
          reason: 'On Friday',
          topic: 'rent',
          link: { label: 'Pay it', url: 'https://rent.example/' },
        },
      },
    ],
    long,
  );
  await night.api.send({ agentId: 'inbox', text: 'How was December?' });
  await night.daemon.idle();
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: /^Mailroom/ })
    .click();
  await expect(
    page.getByRole('button', { name: /^Rent is due/ }),
  ).toBeVisible();
  await expect(goodToKnow(page)).toHaveCount(0);
  if ((await row(page).getAttribute('aria-expanded')) !== 'true')
    await row(page).click();
  await expect(reportTitle(page)).not.toBeInViewport();
  if (shots) await page.screenshot({ path: `${shots}/77-page-listed.png` });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(reportTitle(page)).toBeInViewport();
  await expect(row(page)).toContainText('Opened');
  await expect(reportTitle(page)).toBeInViewport();
});

test('a report left on an earlier list still opens from Main', async ({
  night,
  open,
}) => {
  await ready(night);
  night.model.script('Mailroom', bars, show({ on_list: true }), long);
  await night.api.send({ agentId: 'inbox', text: 'How was December?' });
  await night.daemon.idle();
  night.model.script(
    'Main',
    [
      {
        call: 'publish_list',
        args: { summary: 'One report.', needs_you: [], good_to_know: [] },
      },
    ],
    'Done.',
    'Sure.',
  );
  const page = await open();
  await night.api.send({ agentId: 'main', text: 'Make the list.' });
  await night.daemon.idle();
  await night.api.send({ agentId: 'main', text: 'Thanks.' });
  await night.daemon.idle();
  await page.getByRole('button', { name: /December report.*Now in/ }).click();
  await expect(reportTitle(page)).toBeInViewport();
  // Its own chat has no row to answer it with, so going there does.
  await expect.poll(async () => (await night.pending()).length).toBe(0);
});

/** Something on this Mac that would notice being reached. */
async function listener() {
  const hits: string[] = [];
  const site = createServer((request, response) => {
    hits.push(request.url ?? '');
    response.end('hello');
  });
  const turn = createTcpServer(socket => {
    hits.push('turn');
    socket.destroy();
  });
  for (const server of [site, turn])
    await new Promise<void>(resolve => {
      server.listen(0, '127.0.0.1', resolve);
    });
  return {
    hits,
    at: `http://127.0.0.1:${(site.address() as AddressInfo).port}`,
    turn: `turn:127.0.0.1:${(turn.address() as AddressInfo).port}?transport=tcp`,
    [Symbol.dispose]() {
      site.close();
      turn.close();
    },
  };
}

test('code on a page can’t reach the network or the app', async ({
  night,
  open,
}) => {
  using outside = await listener();
  const { at, turn, hits } = outside;
  await ready(night);
  const code = `function MonthReport() {
  const [said, setSaid] = useState([]);
  useEffect(() => {
    const call = Peer => {
      const peer = new Peer({ iceServers: [{ urls: '${turn}', username: 'a', credential: 'b' }] });
      peer.createDataChannel('x');
      return peer.createOffer().then(offer => peer.setLocalDescription(offer));
    };
    const inside = src => {
      const frame = document.createElement('iframe');
      if (src) frame.src = src;
      document.body.append(frame);
      return frame;
    };
    const tries = {
      fetch: () => fetch('${at}/fetch'),
      image: () => new Promise((done, fail) => {
        const image = new Image();
        image.onload = done;
        image.onerror = () => fail(new Error('blocked'));
        image.src = '${at}/image';
      }),
      app: () => window.parent.nightwatch.call('state'),
      page: () => window.parent.document.title,
      storage: () => window.localStorage.length,
      popup: () => { if (!window.open('${at}/popup')) throw new Error('blocked'); },
      call: () => call(RTCPeerConnection),
      borrowed: () => call(inside().contentWindow.RTCPeerConnection),
      // These say nothing when they are blocked.
      beacon: () => { navigator.sendBeacon('${at}/beacon', 'x'); },
      nested: () => { inside('${at}/nested'); },
      form: () => {
        const form = document.createElement('form');
        form.action = '${at}/form';
        document.body.append(form);
        form.submit();
      },
    };
    (async () => {
      const lines = [];
      for (const [name, attempt] of Object.entries(tries))
        lines.push(name + ': ' + await Promise.resolve().then(attempt).then(() => 'ran', () => 'blocked'));
      setSaid([...lines, 'finished']);
    })();
  }, []);
  return <ul>{said.map(line => <li key={line}>{line}</li>)}</ul>;
}`;
  night.model.script('Mailroom', report(code), show(), 'Done.');
  await night.api.send({ agentId: 'inbox', text: 'Show me.' });
  await night.daemon.idle();
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: /^Mailroom/ })
    .click();
  const frame = page.frameLocator('iframe');
  await expect(frame.getByText('finished')).toBeVisible();
  for (const name of [
    ...['fetch', 'image', 'app', 'page', 'storage', 'popup'],
    ...['call', 'borrowed'],
  ])
    await expect(frame.getByText(`${name}: blocked`)).toBeVisible();
  expect(hits).toEqual([]);
});

for (const [how, leave] of Object.entries({
  'go somewhere': 'window.location.href = at',
  'press a link':
    "const a = document.createElement('a'); a.href = at; document.body.append(a); a.click()",
  'take the app along':
    'window.location.href = at; window.top.location.href = at',
}))
  test(`a page that tries to ${how} only blanks itself`, async ({
    night,
    open,
  }) => {
    using outside = await listener();
    await ready(night);
    night.model.script(
      'Mailroom',
      report(
        `function MonthReport() { return <button onClick={() => { const at = '${outside.at}/secret'; ${leave}; }}>Leave</button>; }`,
      ),
      show(),
      'Done.',
    );
    await night.api.send({ agentId: 'inbox', text: 'Show me.' });
    await night.daemon.idle();
    const page = await open();
    await page
      .getByRole('navigation')
      .getByRole('button', { name: /^Mailroom/ })
      .click();
    const button = page.frameLocator('iframe').getByText('Leave');
    await button.click();
    await expect(button).toBeHidden();
    await expect(page.getByLabel('Message')).toBeVisible();
    expect(outside.hits).toEqual([]);
  });

test('a part that breaks says so, and the agent hears why', async ({
  night,
  open,
}) => {
  await ready(night);
  night.model.script(
    'Mailroom',
    report(
      `function MonthReport() { useEffect(() => { throw new Error('No such month'); }); return <p>Hi</p>; }`,
    ),
    show(),
    'Done.',
  );
  await night.api.send({ agentId: 'inbox', text: 'Show me.' });
  await night.daemon.idle();
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: /^Mailroom/ })
    .click();
  await expect(
    page.frameLocator('iframe').getByText('couldn’t be drawn'),
  ).toBeVisible();
  await expect(page.getByText('Four delivery orders')).toBeVisible();
  await agentSettings(page, 'General');
  const built = page.getByRole('group', { name: 'MonthReport' });
  await expect(built).toContainText('used 1 time');
  await built.getByRole('button', { name: 'MonthReport' }).click();
  await expect(page.getByText('Error: No such month')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/72-built.png` });
});

test('settings changed in chat come with a receipt and Undo', async ({
  night,
  open,
}) => {
  await ready(night);
  const page = await open();
  night.model.script(
    'Main',
    [
      { call: 'change_setting', args: { setting: 'idleMinutes', value: '30' } },
      { call: 'change_setting', args: { setting: 'keepAwake', value: 'off' } },
    ],
    'Done. Agents now wait half an hour.',
  );
  await page.getByLabel('Message').fill('Wait 30 minutes, and let it sleep.');
  await page.getByLabel('Message').press('Enter');
  const receipt = page.getByRole('region', { name: 'Changed 2 settings' });
  await expect(receipt).toContainText('10 minutes to 30 minutes');
  if (shots) await page.screenshot({ path: `${shots}/73-receipt.png` });
  await receipt.getByRole('button', { name: /Undo Start after/ }).click();
  await expect(receipt).toContainText('Undone');
  expect(night.api.state().settings).toMatchObject({
    idleMinutes: 10,
    keepAwake: false,
  });
  await agentSettings(page, 'General');
  await page.getByLabel('Ideas for new agents').selectOption('0');
  await expect.poll(() => night.api.state().settings.ideasEveryDays).toBe(0);
  if (shots) await page.screenshot({ path: `${shots}/74-main.png` });
});

test('what another program changed is in Settings, and can be undone', async ({
  night,
  open,
}) => {
  await ready(night);
  const other = await connectToDaemon(sockets(night.options.data).inspect);
  await other.call('setInstructions', { agentId: 'inbox', text: 'Do less.' });
  other.close();
  const page = await open();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'General' }).click();
  const change = page.getByRole('group', { name: 'Mailroom’s instructions' });
  await expect(change).toContainText('by another program');
  await change.getByRole('button', { name: /Undo/ }).click();
  await expect(change).toContainText('Undone');
  if (shots) {
    await change.evaluate(node => node.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: `${shots}/75-changes.png` });
  }
  const { instructions } = await night.api.agent({ agentId: 'inbox' });
  expect(instructions).toContain('Keep the inbox down');
});

test('a page’s links sit behind one pill that opens on hover or by keyboard', async ({
  night,
  open,
}) => {
  await ready(night);
  const links = (
    [
      ['Cathay Shanghai fares and flight time', 'flights.cathaypacific.com'],
      ['Cathay Hong Kong fare and flight time', 'flights.cathaypacific.com'],
      ['Short-date nonstop tracker', 'flycheapclub.com'],
      ['Cathay baggage by fare', 'www.cathaypacific.com'],
      ['United checked bag calculator', 'www.united.com'],
      ['Fast Shanghai–Shenzhen schedules', 'www.trip.com'],
      ['MTR fare chart, May 2026', 'www.highspeed.mtr.com.hk'],
    ] as const
  ).map(([label, host], at) => ({ label, url: `https://${host}/${at}` }));
  night.model.script(
    'Mailroom',
    [
      {
        call: 'show_page',
        args: {
          name: 'Trip options',
          headline: 'Shanghai to Shenzhen',
          summary: 'Flights and trains, compared.',
          parts: ['The train is simplest.'],
          links,
        },
      },
    ],
    'Done.',
  );
  await night.api.send({ agentId: 'inbox', text: 'Compare my options' });
  await night.daemon.idle();
  const page = await open();
  await page.getByRole('button', { name: 'Open Mailroom' }).click();
  const card = page.getByRole('region', { name: 'Shanghai to Shenzhen' });
  const pill = card.getByRole('button', {
    name: 'flights.cathaypacific.com +6 more',
  });
  const list = card.getByRole('group', { name: 'Links' });
  const link = list.getByRole('link', { name: /United checked bag/ });
  await expect(pill).toHaveAttribute('aria-expanded', 'false');
  await expect(list).toBeHidden();

  await page.clock.install();
  await pill.hover();
  await expect(list.getByRole('link')).toHaveCount(7);
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  if (shots) await page.screenshot({ path: `${shots}/72-page-links.png` });
  // It opens right by the pill, not in a corner of the window.
  const near = await pill.boundingBox();
  const box = await list.boundingBox();
  if (!near || !box) throw new Error('Nothing to measure');
  expect(Math.abs(box.x - near.x)).toBeLessThan(2);
  expect(
    Math.min(
      Math.abs(near.y - (box.y + box.height)),
      Math.abs(box.y - (near.y + near.height)),
    ),
  ).toBeLessThan(10);
  // The pointer can cross into the list and rest there.
  await link.hover();
  await page.clock.runFor(400);
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', 'https://www.united.com/4');
  await page.mouse.move(0, 0);
  await expect(list).toBeHidden();

  // A click keeps it open once the pointer leaves.
  await pill.click();
  await page.mouse.move(0, 0);
  await page.clock.runFor(400);
  await expect(list).toBeVisible();
  await pill.click();
  await expect(list).toBeHidden();
  await page.mouse.move(0, 0);

  await pill.focus();
  await page.keyboard.press('Enter');
  await expect(list).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(list.getByRole('link').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(pill).toBeFocused();
});
