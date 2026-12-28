import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';

const exec = promisify(execFile);
/** `security` cuts longer lines in two, and prints the second half. */
const PIECE = 2000;

/** Where sign-ins and keys live. Never in a file, the database or a log. */
export interface Secrets {
  read(name: string): Promise<string | undefined>;
  write(name: string, value: string | undefined): Promise<void>;
}

const piece = (name: string, index: number) => `${name}:${index}`;

async function readPiece(
  service: string,
  account: string,
): Promise<string | undefined> {
  const found = await exec('security', [
    ...['find-generic-password', '-s', service, '-a', account, '-w'],
  ]).catch(() => undefined);
  return found?.stdout.trim();
}

const removePiece = (service: string, account: string) =>
  exec('security', [
    ...['delete-generic-password', '-s', service, '-a', account],
  ]).then(
    () => true,
    () => false,
  );

/** Goes in on stdin, so it's never among a program's arguments. */
async function writePiece(service: string, account: string, text: string) {
  const child = spawn('security', ['-i'], {
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  child.stdin.end(
    `add-generic-password -U -s ${service} -a ${account} -w ${text}\n`,
  );
  await once(child, 'exit');
  // It reports success either way, so look.
  if ((await readPiece(service, account)) !== text)
    throw new Error('macOS didn’t let Nightwatch use the Keychain.');
}

/** One Keychain service for each kind of secret, such as "nightwatch:model". */
export const keychain = (service: string): Secrets => ({
  async read(name) {
    const count = Number(await readPiece(service, piece(name, 0)));
    if (!count) return undefined;
    const parts: string[] = [];
    for (let index = 1; index <= count; index += 1) {
      const part = await readPiece(service, piece(name, index));
      if (part === undefined) return undefined;
      parts.push(part);
    }
    return Buffer.from(parts.join(''), 'base64url').toString();
  },
  async write(name, value) {
    const text = Buffer.from(value ?? '').toString('base64url');
    const parts = text.match(new RegExp(`.{1,${PIECE}}`, 'g')) ?? [];
    for (const [index, part] of parts.entries())
      await writePiece(service, piece(name, index + 1), part);
    // The count goes last, so a half-written secret is never read.
    if (parts.length)
      await writePiece(service, piece(name, 0), String(parts.length));
    else await removePiece(service, piece(name, 0));
    let extra = parts.length + 1;
    while (await removePiece(service, piece(name, extra))) extra += 1;
  },
});
