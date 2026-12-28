import { lookup } from 'node:dns';
import { request } from 'node:https';
import { isPublic } from './web/address.ts';

/** How a mailing list says it can be left, from the email's own headers. */
export type Unsubscribe =
  | { how: 'press'; url: string }
  | { how: 'mail'; to: string; subject: string; body: string };

/**
 * Only ways that need no page to be opened (RFC 8058 and RFC 2369). A link
 * that leads to a page could be anything, so it doesn't count.
 */
export function unsubscribeFrom(
  addresses: string[],
  oneClick: boolean,
): Unsubscribe | null {
  const urls = addresses.flatMap(text =>
    URL.canParse(text.trim()) ? [new URL(text.trim())] : [],
  );
  const press = urls.find(
    ({ protocol, username, port }) =>
      protocol === 'https:' && !username && !port,
  );
  if (press && oneClick) return { how: 'press', url: press.href };
  const mail = urls.find(({ protocol }) => protocol === 'mailto:');
  if (!mail) return null;
  let to: string;
  try {
    to = decodeURIComponent(mail.pathname);
  } catch {
    return null;
  }
  // One plain address, so a list can't have the user write to others.
  if (!/^[^\s@,;<>"]+@[^\s@,;<>"]+$/.test(to)) return null;
  const line = (name: string) =>
    (mail.searchParams.get(name) ?? '')
      .replaceAll(/[\r\n]+/g, ' ')
      .slice(0, 300);
  return {
    how: 'mail',
    to,
    subject: line('subject') || 'unsubscribe',
    body: line('body') || 'unsubscribe',
  };
}

/** Where it goes, in the user's words. */
export const placeOf = (way: Unsubscribe) =>
  way.how === 'press' ? new URL(way.url).hostname : way.to;

/** The one request the sender asks for. Nothing it answers is followed. */
export const pressUnsubscribe = (url: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const failed = () => {
      reject(new Error('The sender didn’t confirm it. You can try again.'));
    };
    const body = 'List-Unsubscribe=One-Click';
    const { hostname } = new URL(url);
    // A number in place of a name is never looked up, so it's checked here.
    if (/^[\d.]+$|^\[/.test(hostname) && !isPublic(hostname)) {
      failed();
      return;
    }
    const sent = request(
      url,
      {
        method: 'POST',
        timeout: 20_000,
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'content-length': Buffer.byteLength(body),
        },
        // Checked as it connects, so it can't lead into the user's network.
        lookup: (host, options, done) => {
          lookup(host, { ...options, all: true }, (error, found) => {
            const safe = error
              ? []
              : found.filter(({ address }) => isPublic(address));
            const [first] = safe;
            if (!first) done(error ?? new Error('Not public'), '', 4);
            else if (options.all) done(null, safe);
            else done(null, first.address, first.family);
          });
        },
      },
      answer => {
        answer.resume();
        const code = answer.statusCode ?? 500;
        // Being sent elsewhere is not a yes.
        if (code >= 200 && code < 300) resolve();
        else failed();
      },
    );
    sent.on('timeout', () => sent.destroy(new Error('Too slow')));
    sent.on('error', failed);
    sent.end(body);
  });
