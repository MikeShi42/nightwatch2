import { BlockList, isIP } from 'node:net';

/** Machines on the user's own network, which no agent has business reading. */
const own = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['224.0.0.0', 3],
] as const)
  own.addSubnet(address, bits);
for (const [address, bits] of [
  ['::', 127],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  own.addSubnet(address, bits, 'ipv6');

/** Whether an IP address is out on the internet. */
export function isPublic(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(bare)?.[1];
  if (mapped) return isPublic(mapped);
  // The same thing in hex, as browsers write it.
  if (/^::ffff:/i.test(bare)) return false;
  const kind = isIP(bare);
  return kind !== 0 && !own.check(bare, kind === 4 ? 'ipv4' : 'ipv6');
}

/** One spelling for each page, or an explanation of what is wrong with it. */
export function pageAddress(text: string): string {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    throw new Error(`${text} isn’t a full address, such as https://….`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    throw new Error('Only web pages can be opened.');
  if (url.username || url.password)
    throw new Error('An address can’t have a password in it.');
  url.hash = '';
  return url.href;
}

const inText = /https?:\/\/[^\s<>"'`“”‘’]+/g;

/** Every page address mentioned in a text. */
export const addressesIn = (text: string): string[] =>
  (text.match(inText) ?? []).flatMap(found => {
    let address = found.replace(/[.,;:!?…*_]+$/, '');
    // "(see https://a.example)" against ".../Lisbon_(city)".
    while (address.endsWith(')') && !address.includes('('))
      address = address.slice(0, -1);
    try {
      return [pageAddress(address)];
    } catch {
      return [];
    }
  });

export const siteOf = (url: unknown) =>
  URL.canParse(String(url))
    ? new URL(String(url)).hostname.replace(/^www\./, '')
    : 'a page';
