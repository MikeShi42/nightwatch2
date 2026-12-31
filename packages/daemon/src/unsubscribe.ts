import { load } from 'cheerio';
import { dkimVerify } from 'mailauth/lib/dkim/verify';
import { lookup } from 'node:dns';
import { Resolver } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP } from 'node:net';
import { isPublic } from './web/address.ts';

/** How a mailing list says it can be left, from the email's own headers. */
export type Unsubscribe =
  | { how: 'press'; url: string }
  | { how: 'mail'; to: string; subject: string; body: string };

export type UnsubscribeIssue =
  | 'missing-header'
  | 'invalid-headers'
  | 'unsupported-method'
  | 'invalid-sender'
  | 'unverified-sender'
  | 'unsigned-headers'
  | 'raw-read-error'
  | 'verification-error';

export type UnsubscribeCheck =
  { way: Unsubscribe } | { reason: UnsubscribeIssue; manualUrl?: string };

export type ResolveDkimKey = (domain: string) => Promise<string[][]>;

const dns = new Resolver({ timeout: 2_000, tries: 1 });

const oneClickUrl = ({ protocol, username, password, port }: URL) =>
  protocol === 'https:' && !username && !password && !port;

/** Links offered to the user are never opened or previewed by the daemon. */
function manualAddress(value: string | undefined): string | undefined {
  const url = value && URL.parse(value.trim());
  if (!url || !oneClickUrl(url)) return;
  const host = url.hostname.replace(/\.$/, '').replace(/^\[|\]$/g, '');
  const local = isIP(host)
    ? !isPublic(host)
    : !host.includes('.') || /\.(?:localhost|local|home\.arpa)$/.test(host);
  return local ? undefined : url.href;
}

export function bodyUnsubscribeLink(html: string | null, text: string) {
  if (html) {
    const message = load(html);
    let preferences: string | undefined;
    for (const anchor of message('a[href]')) {
      const link = message(anchor);
      const label = (link.attr('aria-label') || link.text())
        .trim()
        .replace(/\s+/g, ' ');
      if (
        /^(?:click here to\s+|to\s+)?(?:unsubscribe|opt out)\b/i.test(label)
      ) {
        const url = manualAddress(link.attr('href'));
        if (url) return url;
      }
      if (
        /^(?:manage|update) (?:your )?(?:email|subscription) preferences\b/i.test(
          label,
        )
      )
        preferences ??= manualAddress(link.attr('href'));
    }
    if (preferences) return preferences;
  }
  const plain =
    /^\s*(?:unsubscribe|opt out)(?:\s+here)?\s*:?\s*<?(https:\/\/[^\s<>]+)/im;
  return manualAddress(plain.exec(text)?.[1]);
}

/** Use only the unsubscribe fields covered by a passing signature from the sender's domain. */
export async function verifiedUnsubscribe(
  raw: Buffer,
  sender: string,
  resolveKey: ResolveDkimKey = domain => dns.resolveTxt(domain),
): Promise<UnsubscribeCheck> {
  const verified = await dkimVerify(raw, {
    strict: true,
    resolver: resolveKey,
  });
  const [from] = verified.headerFrom;
  if (
    verified.fromFields !== 1 ||
    verified.headerFrom.length !== 1 ||
    from?.toLowerCase() !== sender.toLowerCase()
  )
    return { reason: 'invalid-sender' };

  const fields = verified.headers?.parsed ?? [];
  const list = fields.filter(({ key }) => key === 'list-unsubscribe');
  const post = fields.filter(({ key }) => key === 'list-unsubscribe-post');
  if (list.length === 0) return { reason: 'missing-header' };
  if (list.length !== 1 || post.length > 1)
    return { reason: 'invalid-headers' };

  const value = (line: Buffer | undefined) => {
    const text = line?.toString('utf8') ?? '';
    return text
      .slice(text.indexOf(':') + 1)
      .replace(/\r?\n[ \t]+/g, ' ')
      .trim();
  };
  const targets = value(list[0]?.line);
  if (!/^<[^<>]+>(?:[ \t]*,[ \t]*<[^<>]+>)*$/.test(targets))
    return { reason: 'invalid-headers' };
  const addresses = (targets.match(/<[^<>]+>/g) ?? []).map(url =>
    url.slice(1, -1),
  );
  const oneClick = value(post[0]?.line) === 'List-Unsubscribe=One-Click';
  const manualUrl = oneClick
    ? undefined
    : addresses.map(manualAddress).find(Boolean);
  const manual = manualUrl ? { manualUrl } : {};
  const supported = unsubscribeFrom(addresses, oneClick);
  if (!supported) return { reason: 'unsupported-method', ...manual };

  let email: Unsubscribe | null = null;
  let hasSenderSignature = false;
  for (const { status, signingHeaders } of verified.results) {
    if (status.result !== 'pass' || !status.aligned || status.testing) continue;
    hasSenderSignature = true;
    const signed = new Set(
      signingHeaders?.keys
        .toLowerCase()
        .split(':')
        .map(key => key.trim()),
    );
    if (!signed.has('list-unsubscribe')) continue;
    const method =
      supported.how === 'press' && !signed.has('list-unsubscribe-post')
        ? unsubscribeFrom(addresses, false)
        : supported;
    if (method?.how === 'press') return { way: method };
    email ??= method;
  }
  if (email) return { way: email };
  if (
    verified.results.some(
      ({ status }) => status.aligned && status.result === 'temperror',
    )
  )
    return { reason: 'verification-error', ...manual };
  return {
    reason: hasSenderSignature ? 'unsigned-headers' : 'unverified-sender',
    ...manual,
  };
}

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
  const press = urls.find(oneClickUrl);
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
      .slice(0, 5000);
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
    const target = new URL(url);
    if (!oneClickUrl(target)) {
      failed();
      return;
    }
    const { hostname } = target;
    // A number in place of a name is never looked up, so it's checked here.
    if (/^[\d.]+$|^\[/.test(hostname) && !isPublic(hostname)) {
      failed();
      return;
    }
    const sent = request(
      target,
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
