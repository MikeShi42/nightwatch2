import { himalaya } from '@nightwatch/daemon';
import { mailFixture } from '@nightwatch/testkit';
import { dkimSign } from 'mailauth/lib/dkim/sign';
import { generateKeyPairSync } from 'node:crypto';
import { expect, test } from 'vitest';
import { verifiedUnsubscribe } from '../src/unsubscribe.ts';

function signingKey() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const key = publicKey
    .export({ type: 'spki', format: 'der' })
    .toString('base64');
  const resolve = (domain: string) => {
    expect(domain).toBe('mail._domainkey.figma.example');
    return Promise.resolve([[`v=DKIM1; k=rsa; p=${key}`]]);
  };
  const sign = async (raw: string, headerList: string[]) => {
    const { signatures, errors } = await dkimSign(raw, {
      headerList,
      canonicalization: 'simple/simple',
      signatureData: [
        {
          signingDomain: 'figma.example',
          selector: 'mail',
          privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
        },
      ],
    });
    expect(errors).toEqual([]);
    return signatures + raw;
  };
  return { resolve, sign };
}

// The real Himalaya program, against a mailbox folder and a mail server that
// keeps everything it is given.
test('it lists, reads, drafts, archives and replies', async () => {
  await using box = await mailFixture();
  const mail = himalaya(box.account);
  const all = { page: 1, size: 10 };
  const {
    emails: [newest, older],
    more,
  } = await mail.list(all);
  expect(more).toBe(false);
  expect([newest?.subject, older?.subject]).toEqual([
    'Design review',
    'Digest',
  ]);
  expect(await mail.list({ page: 1, size: 1 })).toMatchObject({
    emails: [{ subject: 'Design review' }],
    more: true,
  });
  expect(await mail.list({ page: 2, size: 1 })).toMatchObject({
    emails: [{ subject: 'Digest' }],
  });
  expect(await mail.list({ page: 3, size: 1 })).toEqual({
    emails: [],
    more: false,
  });
  // The rest are older, so a full page is still the last one.
  const since = Date.parse('2026-12-28T12:00:00Z');
  expect(await mail.list({ since, page: 1, size: 2 })).toMatchObject({
    emails: [{ subject: 'Design review' }],
    more: false,
  });
  expect(await mail.list({ ...all, query: 'files were' })).toMatchObject({
    emails: [{ subject: 'Digest' }],
  });

  const message = await mail.read(newest?.id ?? '');
  expect(message).toMatchObject({
    from: { name: 'Priya Raman', email: 'priya@fernhill.example' },
    messageId: 'review@fernhill.example',
    replyTo: { email: 'priya+reviews@fernhill.example' },
    text: 'Does Thursday at 2:00 work?',
    date: '2026-12-28T16:00:00.000Z',
  });
  expect(message.html).toBeNull();
  const digest = await mail.read(older?.id ?? '');
  expect(digest.text).toBe('4 files were updated & saved.');
  expect(digest.html).toContain('<p>4 files were updated');
  expect(digest.unsubscribe).toBeNull();
  expect(
    (await mail.read(digest.id, { verifyUnsubscribe: true })).unsubscribe,
  ).toEqual({ reason: 'unverified-sender' });
  expect(message.unsubscribe).toBeNull();
  expect(
    (await mail.read(message.id, { verifyUnsubscribe: true })).unsubscribe,
  ).toEqual({ reason: 'missing-header' });

  await mail.draftReply({
    id: message.id,
    to: message.replyTo.email,
    body: 'A draft',
  });
  expect(await box.count('Drafts')).toBe(1);
  expect(box.deliveries).toEqual([]);

  await mail.reply({
    id: message.id,
    to: message.replyTo.email,
    body: 'Yes, 2:00 works.',
  });
  expect(box.deliveries).toHaveLength(1);
  expect(box.deliveries[0]?.recipients).toEqual([
    '<priya+reviews@fernhill.example>',
  ]);
  expect(box.deliveries[0]?.message).toContain('Yes, 2:00 works.');
  expect(box.deliveries[0]?.message).toMatch(
    /^In-Reply-To: <review@fernhill\.example>/m,
  );

  await mail.archive(older?.id ?? '');
  expect((await mail.list(all)).emails).toHaveLength(1);
  expect(await box.count('All Mail')).toBe(1);
});

test('Himalaya preserves the signed message for unsubscribe verification', async () => {
  const { resolve, sign } = signingKey();
  await using box = await mailFixture({
    signDigest: raw =>
      sign(raw, ['From', 'List-Unsubscribe', 'List-Unsubscribe-Post']),
  });
  const mail = himalaya(box.account, undefined, resolve);
  const {
    emails: [digest],
  } = await mail.list({ query: 'Digest', page: 1, size: 10 });
  expect(
    (await mail.read(digest?.id ?? '', { verifyUnsubscribe: true }))
      .unsubscribe,
  ).toEqual({ way: { how: 'press', url: 'https://figma.example/leave?id=1' } });
});

test('changed or unsigned destinations never become unsubscribe actions', async () => {
  const { resolve, sign } = signingKey();
  const raw = [
    'From: Figma <digest@figma.example>',
    'List-Unsubscribe: <https://figma.example/leave>, <mailto:leave@figma.example>',
    'List-Unsubscribe-Post: List-Unsubscribe=One-Click',
    '',
    'A digest.',
    '',
  ].join('\r\n');
  const verify = (message: string) =>
    verifiedUnsubscribe(Buffer.from(message), 'digest@figma.example', resolve);
  const full = await sign(raw, [
    'From',
    'List-Unsubscribe',
    'List-Unsubscribe-Post',
  ]);
  expect(await verify(full)).toMatchObject({ way: { how: 'press' } });
  expect(await verify(full.replace('/leave>', '/old-list>'))).toEqual({
    reason: 'unverified-sender',
  });
  expect(
    await verify(await sign(raw, ['From', 'List-Unsubscribe-Post'])),
  ).toEqual({ reason: 'unsigned-headers' });
  expect(
    await verify(await sign(raw, ['From', 'List-Unsubscribe'])),
  ).toMatchObject({
    way: { how: 'mail', to: 'leave@figma.example' },
  });
});

test('an ordinary unsubscribe header link is available for the user to open', async () => {
  const { resolve, sign } = signingKey();
  const raw = await sign(
    'From: digest@figma.example\r\nList-Unsubscribe: <https://figma.example/preferences>\r\n\r\nA digest.\r\n',
    ['From', 'List-Unsubscribe'],
  );
  expect(
    await verifiedUnsubscribe(
      Buffer.from(raw),
      'digest@figma.example',
      resolve,
    ),
  ).toEqual({
    reason: 'unsupported-method',
    manualUrl: 'https://figma.example/preferences',
  });
});

test('only a whole address counts as someone you’ve emailed', async () => {
  await using box = await mailFixture();
  const mail = himalaya(box.account);
  expect(await mail.hasEmailed('Lena@home.example')).toBe(true);
  expect(await mail.hasEmailed('ena@home.example')).toBe(false);
});

test('a send that isn’t confirmed says to check first', async () => {
  await using box = await mailFixture({ refuse: true });
  const mail = himalaya(box.account);
  await expect(
    mail.send({ to: ['lena@home.example'], subject: 'Hi', body: 'Hello' }),
  ).rejects.toThrow('Look in Sent');
});
