import { load } from 'cheerio';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import * as v from 'valibot';
import type { GoogleAccount } from './daemon.ts';
import { program } from './google.ts';
import {
  pressUnsubscribe,
  verifiedUnsubscribe,
  type ResolveDkimKey,
  type UnsubscribeCheck,
} from './unsubscribe.ts';
import type { MailAddress, MailClient, MailSummary } from './mail.ts';

const exec = promisify(execFile);
const DAY = 24 * 60 * 60_000;
const PAGE = 100;
/** Enough for a very busy week, and an end to the loop. */
const MOST = 500;

const AddressSchema = v.object({
  name: v.optional(v.nullable(v.string())),
  email: v.string(),
});
const EnvelopesSchema = v.object({
  envelopes: v.array(
    v.object({
      id: v.string(),
      subject: v.nullish(v.string(), ''),
      from: v.array(AddressSchema),
      to: v.array(AddressSchema),
      date: v.nullable(v.string()),
    }),
  ),
});
const HeaderAddressesSchema = v.object({
  Address: v.object({
    List: v.array(
      v.object({
        name: v.optional(v.nullable(v.string())),
        address: v.optional(v.nullable(v.string())),
      }),
    ),
  }),
});
const MessageSchema = v.object({
  text_body: v.array(v.number()),
  html_body: v.array(v.number()),
  attachments: v.array(v.number()),
  parts: v.array(
    v.object({
      headers: v.array(v.object({ name: v.unknown(), value: v.unknown() })),
      body: v.unknown(),
    }),
  ),
});

const partsOf = (
  message: v.InferOutput<typeof MessageSchema>,
  indexes: number[],
  kind: 'Text' | 'Html',
) => {
  const attached = new Set(message.attachments);
  return [...new Set(indexes)]
    .filter(index => !attached.has(index))
    .map(index => {
      const body = message.parts[index]?.body as
        Record<string, unknown> | undefined;
      const text = body?.[kind];
      return typeof text === 'string' ? text : '';
    })
    .filter(Boolean)
    .join('\n\n');
};
const htmlOf = (message: v.InferOutput<typeof MessageSchema>) =>
  partsOf(message, message.html_body, 'Html');

function textOf(message: v.InferOutput<typeof MessageSchema>): string {
  let text = partsOf(message, message.text_body, 'Text');
  if (!text.trim()) {
    const page = load(htmlOf(message));
    page('script,style,noscript,svg,head').remove();
    page('p,div,li,br,tr,h1,h2,h3').append('\n');
    text = page.root().text();
  }
  return text
    .replaceAll(/[\t\r ]+/g, ' ')
    .replaceAll(/\n\s*\n+/g, '\n\n')
    .trim();
}

const person = (from: {
  name?: string | null | undefined;
  email: string;
}): MailAddress => ({ name: from.name ?? '', email: from.email });

/** The user's mailbox, through the Himalaya command-line email client. */
export function himalaya(
  { account, configPath }: Pick<GoogleAccount, 'account' | 'configPath'>,
  binary = program('himalaya'),
  resolveDkimKey?: ResolveDkimKey,
): MailClient {
  // Its output can hold private mail, so errors never repeat it.
  async function command(args: string[], json = true): Promise<Buffer> {
    try {
      const { stdout } = await exec(
        binary,
        [
          ...['--account', account, ...(json ? ['--json'] : [])],
          ...['--log-level', 'off', '--config', configPath, ...args],
        ],
        {
          encoding: 'buffer',
          timeout: 30_000,
          maxBuffer: 16 * 1024 * 1024,
          env: { ...process.env, RUST_LOG: 'off' },
        },
      );
      return stdout;
    } catch {
      throw new Error(
        'Gmail didn’t answer. Check your connection, or connect Gmail again.',
      );
    }
  }

  const search = async (mailbox: string, query: string, page = 1) =>
    v.parse(
      EnvelopesSchema,
      JSON.parse(
        (
          await command([
            ...['envelope', 'search', '--mailbox', mailbox],
            ...['--page', String(page), '--page-size', String(PAGE)],
            ...['--', query],
          ])
        ).toString('utf8'),
      ),
    ).envelopes;

  const temporary = async <T>(
    text: string | Buffer,
    use: (path: string) => Promise<T>,
  ): Promise<T> => {
    const folder = await mkdtemp(join(tmpdir(), 'nightwatch-'));
    try {
      const path = join(folder, 'message');
      await writeFile(path, text, { mode: 0o600 });
      return await use(path);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  };

  const compose = (args: string[], body: string, id?: string) =>
    temporary(body, path =>
      command(
        ['message', ...args, '--body-file', path, ...(id ? ['--', id] : [])],
        false,
      ),
    );
  const composeReply = (id: string, to: string, body: string) =>
    compose(
      ['reply', '--mailbox=inbox', '--posting-style', 'none', `--to=${to}`],
      body,
      id,
    );
  const deliver = (raw: Buffer) =>
    temporary(raw, async path => {
      await command(['message', 'send', '--', path]).catch(() => {
        // It may have failed after Gmail took it, so nobody should just retry.
        throw new Error(
          'Gmail didn’t confirm it. Look in Sent before you try again.',
        );
      });
    });

  return {
    async list({ since, query }) {
      const conditions = [
        // Whole days only, so it asks for one more and trims below.
        since === undefined
          ? ''
          : `after ${new Date(since - 2 * DAY).toISOString().slice(0, 10)}`,
        query
          ? `(from ${quoted(query)} or subject ${quoted(query)} or body ${quoted(query)})`
          : '',
      ]
        .filter(Boolean)
        .join(' and ');
      const found: MailSummary[] = [];
      for (let page = 1; found.length < MOST; page += 1) {
        const envelopes = await search(
          'inbox',
          `${conditions} order by date desc`.trim(),
          page,
        );
        for (const { id, subject, from, date } of envelopes)
          found.push({
            id,
            subject: subject.slice(0, 500),
            from: person(from[0] ?? { email: '' }),
            date: date ?? '',
          });
        if (envelopes.length < PAGE) break;
      }
      return since === undefined
        ? found
        : // One without a readable date is kept, so it can't be missed.
          found.filter(({ date }) => !(Date.parse(date) < since));
    },

    async read(id, options) {
      const message = v.parse(
        MessageSchema,
        JSON.parse(
          (
            await command(['message', 'read', '--mailbox', 'inbox', '--', id])
          ).toString('utf8'),
        ),
      );
      const headers = message.parts[0]?.headers ?? [];
      const value = (name: string) =>
        headers.find(header => header.name === name)?.value;
      const people = (name: string): MailAddress[] => {
        const parsed = v.safeParse(HeaderAddressesSchema, value(name));
        return parsed.success
          ? parsed.output.Address.List.flatMap(({ name: called, address }) =>
              address ? [{ name: called ?? '', email: address }] : [],
            )
          : [];
      };
      const subject = v.safeParse(
        v.object({ Text: v.string() }),
        value('subject'),
      );
      const messageId = v.safeParse(
        v.object({ Text: v.pipe(v.string(), v.regex(/^[^<>\s]+$/)) }),
        value('message_id'),
      );
      const [from] = people('from');
      if (!from) throw new Error('That email is no longer in the inbox.');
      let unsubscribe: UnsubscribeCheck | null = null;
      if (options?.verifyUnsubscribe) {
        if (headers.some(({ name }) => name === 'list_unsubscribe')) {
          const raw = await command(
            ['message', 'read', '--mailbox', 'inbox', '--raw', '--', id],
            false,
          ).catch(() => null);
          unsubscribe = raw
            ? await verifiedUnsubscribe(raw, from.email, resolveDkimKey).catch(
                (): UnsubscribeCheck => ({ reason: 'verification-error' }),
              )
            : { reason: 'raw-read-error' };
        } else {
          unsubscribe = { reason: 'missing-header' };
        }
      }
      return {
        id,
        from,
        ...(messageId.success ? { messageId: messageId.output.Text } : {}),
        subject: subject.success ? subject.output.Text.slice(0, 500) : '',
        date: dateOf(value('date')),
        text: textOf(message),
        // Longer than any real email, and an end to what the app has to draw.
        html: htmlOf(message).slice(0, 2_000_000) || null,
        replyTo: people('reply_to')[0] ?? from,
        unsubscribe,
      };
    },

    async draftReply({ id, to, body }) {
      const raw = await composeReply(id, to, body);
      await temporary(raw, path =>
        command([
          ...['message', 'add', '--mailbox', 'drafts'],
          ...['--flag', 'draft', 'seen', '--', path],
        ]),
      );
    },

    async archive(id) {
      await command([
        ...['message', 'move', '--from', 'inbox', '--to', 'archive', '--', id],
      ]);
    },

    async reply({ id, to, body }) {
      await deliver(await composeReply(id, to, body));
    },

    async send({ to, subject, body }) {
      await deliver(
        await compose(
          ['compose', ...to.map(a => `--to=${a}`), `--subject=${subject}`],
          body,
        ),
      );
    },

    async unsubscribe(way) {
      if (way.how === 'press') await pressUnsubscribe(way.url);
      else
        await this.send({
          to: [way.to],
          subject: way.subject,
          body: way.body,
        });
    },

    async hasEmailed(address) {
      const wanted = address.toLowerCase();
      // Search matches part of an address, so check for the whole one.
      const sent = await search('sent', `to ${quoted(wanted)}`);
      return sent.some(({ to }) =>
        to.some(({ email }) => email.toLowerCase() === wanted),
      );
    },
  };
}

/** Quoted for the search language, without characters that could end it. */
const quoted = (text: string) => `"${text.replaceAll(/["\\\r\n]/g, ' ')}"`;

function dateOf(value: unknown): string {
  const parsed = v.safeParse(
    v.object({
      DateTime: v.object({
        year: v.number(),
        month: v.number(),
        day: v.number(),
        hour: v.number(),
        minute: v.number(),
        second: v.number(),
        tz_before_gmt: v.boolean(),
        tz_hour: v.number(),
        tz_minute: v.number(),
      }),
    }),
    value,
  );
  if (!parsed.success) return '';
  const d = parsed.output.DateTime;
  const offset = (d.tz_hour * 60 + d.tz_minute) * (d.tz_before_gmt ? -1 : 1);
  const time =
    Date.UTC(d.year, d.month - 1, d.day, d.hour, d.minute, d.second) -
    offset * 60_000;
  return Number.isFinite(time) ? new Date(time).toISOString() : '';
}
