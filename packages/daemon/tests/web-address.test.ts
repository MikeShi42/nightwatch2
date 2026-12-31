import { expect, test } from 'vitest';
import { addressesIn, isPublic, pageAddress } from '../src/web/address.ts';

test('only addresses out on the internet are public', () => {
  for (const address of [
    '1.1.1.1',
    '142.250.72.14',
    '2606:4700::1111',
    '::ffff:8.8.8.8',
  ])
    expect(isPublic(address), address).toBe(true);
  for (const address of [
    '127.0.0.1',
    '10.1.2.3',
    '172.20.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.100.1.1',
    '0.0.0.0',
    '255.255.255.255',
    '::1',
    '[::1]',
    '::',
    'fe80::1%en0',
    'fd00::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '64:ff9b::7f00:1',
    'localhost',
    '',
  ])
    expect(isPublic(address), address).toBe(false);
});

test('page addresses have one spelling, and only the web counts', () => {
  expect(pageAddress(' https://Shop.example/a#reviews ')).toBe(
    'https://shop.example/a',
  );
  for (const bad of [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://me:secret@shop.example/',
    'shop.example',
  ])
    expect(() => pageAddress(bad), bad).toThrow();
});

test('finds the addresses in a text, without the punctuation around them', () => {
  expect(
    addressesIn(
      'See https://a.example/x?y=1, (https://b.example/z) and https://c.example/Lisbon_(city). Not file:///x.',
    ),
  ).toEqual([
    'https://a.example/x?y=1',
    'https://b.example/z',
    'https://c.example/Lisbon_(city)',
  ]);
});
