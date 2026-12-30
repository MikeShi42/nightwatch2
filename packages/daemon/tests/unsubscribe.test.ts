import { expect, test } from 'vitest';
import {
  bodyUnsubscribeLink,
  pressUnsubscribe,
  unsubscribeFrom,
} from '../src/unsubscribe.ts';

const page = 'https://news.example/leave?id=1';

test('one press is used only when the sender says that is enough', () => {
  expect(unsubscribeFrom([page], true)).toEqual({ how: 'press', url: page });
  // Otherwise it's a page, which could be anything.
  expect(unsubscribeFrom([page], false)).toBeNull();
  expect(unsubscribeFrom(['http://news.example/leave'], true)).toBeNull();
});

test('an email goes to the list alone', () => {
  const list = 'mailto:leave@news.example?subject=Stop%0D%0ABcc:a@b.example';
  expect(unsubscribeFrom([list, page], false)).toEqual({
    how: 'mail',
    to: 'leave@news.example',
    subject: 'Stop Bcc:a@b.example',
    body: 'unsubscribe',
  });
  expect(
    unsubscribeFrom(['mailto:leave@news.example,boss@work.example'], false),
  ).toBeNull();
});

test('it never reaches into the user’s own network', async () => {
  for (const url of ['https://127.0.0.1/u', 'https://localhost/u'])
    await expect(pressUnsubscribe(url)).rejects.toThrow('didn’t confirm');
});

test('manual links require an unsubscribe label and an external HTTPS address', () => {
  expect(
    bodyUnsubscribeLink(
      `<a href="https://news.example/prefs">Manage your email preferences</a>
       <a href="${page}">Click <strong>here</strong> to unsubscribe</a>`,
      '',
    ),
  ).toBe(page);
  expect(bodyUnsubscribeLink(null, `Footer\nUnsubscribe: <${page}>`)).toBe(
    page,
  );
  expect(
    bodyUnsubscribeLink(
      `<a href="https://127.0.0.1/leave">Unsubscribe</a>
       <a href="javascript:void(0)">Unsubscribe</a>
       <a href="https://name@news.example/leave">Unsubscribe</a>
       <a href="${page}">More</a>`,
      `See our news at ${page}`,
    ),
  ).toBeUndefined();
});
