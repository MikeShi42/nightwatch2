import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const headers = (fields: Record<string, string>) =>
  Object.entries({ 'MIME-Version': '1.0', ...fields })
    .map(([name, value]) => `${name}: ${value}`)
    .join('\r\n');

/** A mailbox in a folder and a mail server that delivers to nobody. */
export async function mailFixture({
  refuse = false,
  signDigest,
}: {
  refuse?: boolean;
  signDigest?: (raw: string) => Promise<string>;
} = {}) {
  const root = await mkdtemp(join(tmpdir(), 'nw-mail-'));
  for (const box of ['INBOX', 'All Mail', 'Drafts', 'Sent'])
    for (const part of ['cur', 'new', 'tmp'])
      await mkdir(join(root, 'mail', box, part), { recursive: true });
  const put = async (box: string, name: string, head: string, body: string) => {
    const raw = `${head}\r\n\r\n${body}`;
    await writeFile(
      join(root, 'mail', box, 'cur', `${name}:2,S`),
      name === 'digest' && signDigest ? await signDigest(raw) : raw,
    );
  };
  await put(
    'INBOX',
    'review',
    headers({
      From: 'Priya Raman <priya@fernhill.example>',
      'Reply-To': 'priya+reviews@fernhill.example',
      To: 'maya@fernhill.example',
      Subject: 'Design review',
      Date: 'Mon, 28 Dec 2026 08:00:00 -0800',
      'Message-ID': '<review@fernhill.example>',
      'Content-Type': 'text/plain; charset=utf-8',
    }),
    'Does Thursday at 2:00 work?',
  );
  await put(
    'INBOX',
    'digest',
    headers({
      From: 'Figma <digest@figma.example>',
      To: 'maya@fernhill.example',
      Subject: 'Digest',
      Date: 'Sun, 27 Dec 2026 08:00:00 -0800',
      'Message-ID': '<digest@figma.example>',
      'List-Unsubscribe':
        '<https://figma.example/leave?id=1>, <mailto:leave@figma.example?subject=stop>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      'Content-Type': 'text/html; charset=utf-8',
    }),
    '<html><head><title>x</title></head><body><script>bad()</script><p>4 files were updated &amp; saved.</p></body></html>',
  );
  await put(
    'Sent',
    'lena',
    headers({
      From: 'maya@fernhill.example',
      To: 'Lena <lena@home.example>',
      Subject: 'Lease',
      Date: 'Sat, 26 Dec 2026 08:00:00 -0800',
      'Message-ID': '<lease@fernhill.example>',
      'Content-Type': 'text/plain',
    }),
    'Hi Lena',
  );

  const deliveries: { recipients: string[]; message: string }[] = [];
  const open = new Set<Socket>();
  const server = createServer(socket => {
    open.add(socket);
    socket.on('close', () => open.delete(socket));
    socket.on('error', () => undefined);
    const say = (line: string) => socket.write(`${line}\r\n`);
    say('220 localhost ESMTP');
    let waiting = '';
    let recipients: string[] = [];
    let message: string[] | undefined;
    socket.on('data', chunk => {
      waiting += chunk.toString();
      const lines = waiting.split('\r\n');
      waiting = lines.pop() ?? '';
      for (const line of lines) {
        if (message) {
          if (line !== '.') message.push(line);
          else {
            deliveries.push({ recipients, message: message.join('\r\n') });
            message = undefined;
            say('250 kept');
          }
        } else if (/^RCPT TO:/i.test(line)) {
          recipients.push(line.slice(8).trim());
          say(refuse ? '550 no' : '250 OK');
        } else if (/^MAIL FROM:/i.test(line)) {
          recipients = [];
          say('250 OK');
        } else if (line.toUpperCase() === 'DATA') {
          message = [];
          say('354 go on');
        } else if (line.toUpperCase() === 'QUIT') socket.end('221 bye\r\n');
        else say('250 localhost');
      }
    });
  });
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No port');

  const configPath = join(root, 'himalaya.toml');
  await writeFile(
    configPath,
    `[accounts.test]
email = "maya@fernhill.example"
maildir.root = ${JSON.stringify(join(root, 'mail'))}
mailbox.alias.inbox = "INBOX"
mailbox.alias.archive = "All Mail"
mailbox.alias.drafts = "Drafts"
mailbox.alias.sent = "Sent"
smtp.server = "smtp://127.0.0.1:${address.port}"
smtp.starttls = false
`,
  );
  return {
    account: { account: 'test', configPath },
    deliveries,
    async count(box: string) {
      const files = await Promise.all(
        ['cur', 'new'].map(part => readdir(join(root, 'mail', box, part))),
      );
      return files.flat().length;
    },
    async [Symbol.asyncDispose]() {
      for (const socket of open) socket.destroy();
      await new Promise(resolve => server.close(resolve));
      await rm(root, { recursive: true, force: true });
    },
  };
}
