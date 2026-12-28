import { himalaya } from '@nightwatch/daemon';
import { mailFixture } from '@nightwatch/testkit';
import { expect, test } from 'vitest';

// The real Himalaya program, against a mailbox folder and a mail server that
// keeps everything it is given.
test('it lists, reads, drafts, archives and replies', async () => {
  await using box = await mailFixture();
  const mail = himalaya(box.account);
  const [newest, older] = await mail.list({});
  expect([newest?.subject, older?.subject]).toEqual([
    'Design review',
    'Digest',
  ]);
  expect(
    await mail.list({ since: Date.parse('2026-12-28T12:00:00Z') }),
  ).toHaveLength(1);
  expect(await mail.list({ query: 'files were' })).toMatchObject([
    { subject: 'Digest' },
  ]);

  const message = await mail.read(newest?.id ?? '');
  expect(message).toMatchObject({
    from: { name: 'Priya Raman', email: 'priya@fernhill.example' },
    replyTo: { email: 'priya+reviews@fernhill.example' },
    text: 'Does Thursday at 2:00 work?',
    date: '2026-12-28T16:00:00.000Z',
  });
  expect(message.html).toBeNull();
  const digest = await mail.read(older?.id ?? '');
  expect(digest.text).toBe('4 files were updated & saved.');
  expect(digest.html).toContain('<p>4 files were updated');
  expect(digest.unsubscribe).toEqual({
    how: 'press',
    url: 'https://figma.example/leave?id=1',
  });
  expect(message.unsubscribe).toBeNull();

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
  expect(await mail.list({})).toHaveLength(1);
  expect(await box.count('All Mail')).toBe(1);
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
