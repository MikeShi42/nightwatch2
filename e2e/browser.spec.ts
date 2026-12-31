import electron from 'electron';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { systemClock } from '../packages/daemon/src/clock.ts';
import { HiddenBrowser } from '../packages/daemon/src/web/browser.ts';
import { expect, test as base } from '@playwright/test';

/** Pages on this machine, and the real hidden browser that reads them. */
const test = base.extend<{
  site: { origin: string; sent: string[]; other: string };
  web: HiddenBrowser;
}>({
  // eslint-disable-next-line no-empty-pattern
  site: async ({}, use) => {
    const sent: string[] = [];
    const serve = async (site: Server) => {
      await new Promise<void>(resolve => {
        site.listen(0, '127.0.0.1', resolve);
      });
      return `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
    };
    const secret = createServer((_request, response) => {
      sent.push('the private server was reached');
      response.end('private');
    });
    const other = await serve(secret);
    const site = createServer((request, response) => {
      const path = request.url ?? '/';
      const html = (body: string) => {
        response.setHeader('content-type', 'text/html; charset=utf-8');
        response.end(`<!doctype html><title>Tent shop</title>${body}`);
      };
      if (path.startsWith('/search'))
        html(`
          <div class="result result--ad"><a class="result__a" href="https://ads.example">Ad</a></div>
          <div class="result"><a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Ftents.example%2Ftwo">Two person tent</a>
          <a class="result__snippet">Light and dry.</a></div>`);
      else if (path === '/tent')
        html(`
          <script type="application/ld+json">{"@type":"Product","name":"Tent","offers":{"price":219.5,"priceCurrency":"USD","availability":"https://schema.org/InStock"}}</script>
          <main><h1>Tent</h1><p id="price">Loading</p><a href="/sizes">Sizes</a></main>
          <img src="${other}/pixel"><script>
          fetch('${other}/steal').catch(() => {});
          document.cookie = 'seen=yes';
          setTimeout(() => { document.getElementById('price').textContent = 'Now $219.50. ' + 'Roomy. '.repeat(60); }, 300);
          </script>`);
      else if (path === '/inside') {
        response.writeHead(302, { location: `${other}/admin` });
        response.end();
      } else if (path === '/file') {
        response.setHeader('content-type', 'application/pdf');
        response.end('%PDF');
      } else if (path === '/ask')
        html(`<form method="post" action="/sent"><label>Your name <input name="name" required></label>
          <label>Size <select name="size"><option value="2">Two people</option><option value="4">Four people</option></select></label>
          <label>News <input type="checkbox" name="news"></label><input type="hidden" name="token" value="t1">
          <button>Ask for a price</button></form>`);
      else if (path === '/sent') {
        let body = '';
        request.on('data', chunk => (body += String(chunk)));
        request.on('end', () => {
          sent.push(body);
          html('<p>Thanks, we got it.</p>');
        });
      } else if (path === '/refused') {
        response.statusCode = 403;
        html('<p>Access denied</p>');
      } else {
        html(request.headers.cookie ?? 'No cookies');
      }
    });
    const origin = await serve(site);
    await use({ origin, sent, other });
    site.closeAllConnections();
    secret.closeAllConnections();
    site.close();
    secret.close();
  },
  web: async ({ site }, use, info) => {
    const browser = new HiddenBrowser({
      clock: systemClock,
      program: electron as unknown as string,
      script: fileURLToPath(
        new URL('../packages/app/dist/browser.cjs', import.meta.url),
      ),
      folder: info.outputPath('browser'),
      env: {
        NIGHTWATCH_WEB_TEST: new URL(site.origin).host,
        NIGHTWATCH_WEB_SEARCH: `${site.origin}/search`,
      },
    });
    await use(browser);
    browser.close();
  },
});

test('searches, and reads a page that fills itself in', async ({
  site,
  web,
}) => {
  expect(await web.search('tents')).toEqual([
    {
      title: 'Two person tent',
      url: 'https://tents.example/two',
      text: 'Light and dry.',
    },
  ]);
  const page = await web.open(`${site.origin}/tent`);
  expect(page).toMatchObject({
    title: 'Tent shop',
    links: [{ text: 'Sizes', url: `${site.origin}/sizes` }],
    products: [
      { name: 'Tent', price: '219.5', currency: 'USD', available: 'InStock' },
    ],
  });
  expect(page.text).toContain('Now $219.50.');
  // Nothing is remembered from one page to the next.
  const next = await web.open(`${site.origin}/other`);
  expect(next.text).toContain('No cookies');
});

test('never reaches into the user’s own network', async ({ site, web }) => {
  await expect(web.open(`${site.other}/admin`)).rejects.toThrow(
    'isn’t on the public web',
  );
  await expect(web.open(`${site.origin}/inside`)).rejects.toThrow(
    'isn’t on the public web',
  );
  await web.open(`${site.origin}/tent`);
  await expect(web.open(`${site.origin}/file`)).rejects.toThrow('a file');
  expect(site.sent).toEqual([]);
});

test('a page the site refuses to show counts as failed', async ({
  site,
  web,
}) => {
  await expect(web.open(`${site.origin}/refused`)).rejects.toThrow(
    'The site answered with an error (403).',
  );
  // One failure says nothing about the next page.
  expect((await web.open(`${site.origin}/tent`)).title).toBe('Tent shop');
});

test('fills in and sends a form once', async ({ site, web }) => {
  const url = `${site.origin}/ask`;
  const { forms } = await web.open(url);
  expect(forms).toEqual([
    {
      button: 'Ask for a price',
      fields: [
        { name: 'name', label: 'Your name', kind: 'text', required: true },
        {
          name: 'size',
          label: expect.stringContaining('Size') as unknown as string,
          kind: 'select-one',
          required: false,
          options: ['Two people', 'Four people'],
        },
        { name: 'news', label: 'News', kind: 'checkbox', required: false },
      ],
    },
  ]);
  await expect(
    web.submit({ url, form: 0, values: [{ name: 'size', value: 'Six' }] }),
  ).rejects.toThrow('isn’t a choice');
  await expect(web.submit({ url, form: 0, values: [] })).rejects.toThrow(
    'Your name',
  );
  expect(site.sent).toEqual([]);
  const after = await web.submit({
    url,
    form: 0,
    values: [
      { name: 'name', value: 'Maya' },
      { name: 'size', value: 'Four people' },
    ],
  });
  expect(after.text).toContain('Thanks, we got it.');
  expect(site.sent).toEqual(['name=Maya&size=4&token=t1']);
});
