import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { GoogleAccount } from './daemon.ts';

const exec = promisify(execFile);
const quote = (value: string | string[]) => JSON.stringify(value);
const shellQuote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

/** A copy in ~/.local/bin wins, then Homebrew, then PATH. */
export function program(name: 'himalaya' | 'calendula' | 'ortie'): string {
  const places = [join(homedir(), '.local/bin'), '/opt/homebrew/bin'];
  return (
    places.map(place => join(place, name)).find(path => existsSync(path)) ??
    name
  );
}

// The public app identity of Thunderbird, as Ortie documents it. Its secret is
// not a secret. Fine for testing on one Mac. Nightwatch needs its own identity
// before anyone else uses it.
const clientId =
  '406964657835-aq8lmia8j95dhl1a2bvharmfk3t1hgqj.apps.googleusercontent.com';
const publicSecret = 'kSmqreRr0qwBWJgbf5Y-PjSU';

export type GoogleService = 'gmail' | 'calendar';
const services = {
  gmail: {
    name: 'Gmail',
    program: 'himalaya',
    scope: 'https://mail.google.com/',
  },
  calendar: {
    name: 'Google Calendar',
    program: 'calendula',
    scope: 'https://www.googleapis.com/auth/calendar',
  },
} as const;

/**
 * Sign-in and client settings, one sign-in per service, so connecting email
 * never hands over the calendar. Tokens only ever live in the macOS Keychain.
 */
export function googleConfigs(
  id: GoogleService,
  address: string,
  ortieConfig: string,
) {
  const service = `nightwatch:ortie:${id}`;
  const token = quote([
    program('ortie'),
    ...['--config', ortieConfig, '--account', id, '--log-level', 'off'],
    ...['token', 'show', '--auto-refresh'],
  ]);
  return {
    ortie: `[accounts.${id}]
client-id = ${quote(clientId)}
client-secret.raw = ${quote(publicSecret)}
endpoints.authorization = "https://accounts.google.com/o/oauth2/v2/auth"
endpoints.token = "https://oauth2.googleapis.com/token"
endpoints.redirection = "http://localhost:53682"
scopes = [${quote(services[id].scope)}]
extras.access_type = "offline"
extras.prompt = "consent"
extras.login_hint = ${quote(address)}
auto-refresh = true
storage.read.command = ${quote(['security', 'find-generic-password', '-s', service, '-a', address, '-w'])}
storage.write.command = ${quote(`security add-generic-password -U -s ${shellQuote(service)} -a ${shellQuote(address)} -w "$(cat)"`)}
`,
    client:
      id === 'calendar'
        ? // Google's own API is closed to this app identity, so it uses CalDAV.
          `[accounts.calendar]
caldav.home = "https://apidata.googleusercontent.com/caldav/v2"
caldav.auth.bearer.token.command = ${token}
calendar.default = ${quote(`${address}/events`)}
`
        : `[accounts.gmail]
email = ${quote(address)}
imap.server = "imaps://imap.gmail.com:993"
imap.sasl.xoauth2.username = ${quote(address)}
imap.sasl.xoauth2.token.command = ${token}
mailbox.alias.inbox = "INBOX"
mailbox.alias.archive = "[Gmail]/All Mail"
mailbox.alias.sent = "[Gmail]/Sent Mail"
mailbox.alias.drafts = "[Gmail]/Drafts"
mailbox.alias.trash = "[Gmail]/Trash"
smtp.server = "smtps://smtp.gmail.com:465"
smtp.sasl.xoauth2.username = ${quote(address)}
smtp.sasl.xoauth2.token.command = ${token}
`,
  };
}

/**
 * Opens Google's consent page in the user's browser and waits for them. Ortie
 * puts the token in the Keychain. Its output may hold secrets, so errors never
 * include it.
 */
export async function signInToGoogle(
  id: GoogleService,
  address: string,
  folder: string,
  signal: AbortSignal,
  openPage: (url: string) => Promise<unknown> = url => exec('open', [url]),
): Promise<GoogleAccount> {
  if (!/^[\w.!#$%&'*+/=?^`{|}~-]+@[\w.-]+\.[a-zA-Z]{2,}$/.test(address))
    throw new Error('Enter your whole Gmail address.');
  const { name: label, program: client } = services[id];
  for (const name of [client, 'ortie'] as const)
    await exec(program(name), ['--version']).catch(() => {
      throw new Error(
        `${label} needs two small programs, ${client} and ortie. Install them, then try again.`,
      );
    });
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const ortieConfig = join(
    folder,
    id === 'gmail' ? 'ortie.toml' : 'ortie-calendar.toml',
  );
  const configPath = join(folder, `${client}.toml`);
  const configs = googleConfigs(id, address, ortieConfig);
  writeFileSync(ortieConfig, configs.ortie, { mode: 0o600 });
  writeFileSync(configPath, configs.client, { mode: 0o600 });

  const ortie = (args: string[], failure: string) =>
    exec(
      program('ortie'),
      [
        ...['--config', ortieConfig, '--account', id],
        ...['--log-level', 'off', ...args],
      ],
      { timeout: 60_000 },
    ).catch(() => {
      throw new Error(failure);
    });
  const { stdout } = await ortie(
    ['auth', 'get', '--json'],
    'Couldn’t start the Google sign-in.',
  );
  const started = JSON.parse(stdout) as {
    authorization_uri: string;
    state: string;
    pkce_code_verifier?: string;
  };
  const redirected = await waitForRedirect(label, started.state, signal, () =>
    openPage(started.authorization_uri),
  );
  await ortie(
    [
      ...['auth', 'resume', '--state', started.state],
      ...(started.pkce_code_verifier
        ? ['--pkce', started.pkce_code_verifier]
        : []),
      redirected,
    ],
    'Google’s sign-in didn’t finish. Try again.',
  );
  await ortie(
    ['token', 'inspect'],
    'The sign-in finished, but nothing was saved to the Keychain.',
  );
  return { address, account: id, configPath };
}

/** Takes the token off this Mac. */
export async function signOutOfGoogle(id: GoogleService, address: string) {
  await exec('security', [
    ...['delete-generic-password', '-s', `nightwatch:ortie:${id}`],
    ...['-a', address],
  ]).catch(() => undefined);
}

const PORT = 53_682;

async function waitForRedirect(
  label: string,
  state: string,
  given: AbortSignal,
  open: () => Promise<unknown>,
): Promise<string> {
  const servers: Server[] = [];
  const page = (text: string) =>
    `<!doctype html><meta charset="utf-8"><title>Nightwatch</title><p style="font:16px system-ui;margin:3em">${text}</p>`;
  const signal = AbortSignal.any([given, AbortSignal.timeout(10 * 60_000)]);
  try {
    return await new Promise<string>((resolve, reject) => {
      const answer: RequestListener = (request, response) => {
        const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
        // Without our state it isn't the answer to our question.
        if (url.pathname !== '/' || url.searchParams.get('state') !== state) {
          response.writeHead(404).end();
          return;
        }
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        if (url.searchParams.has('code')) {
          response.end(page(`${label} is connected. You can close this tab.`));
          resolve(url.href);
        } else {
          response.end(
            page(`${label} isn’t connected. You can close this tab.`),
          );
          reject(new Error('The Google sign-in was cancelled.'));
        }
      };
      signal.addEventListener('abort', () => {
        reject(
          new Error(
            given.aborted
              ? 'The Google sign-in was cancelled.'
              : 'The Google sign-in timed out.',
          ),
        );
      });
      // A browser may take localhost to mean either address.
      const listen = (host: string) =>
        new Promise<void>((done, failed) => {
          const server = createServer(answer);
          server.once('error', (error: NodeJS.ErrnoException) => {
            if (host === '::1' && error.code === 'EADDRNOTAVAIL') done();
            else failed(error);
          });
          server.listen(PORT, host, () => {
            servers.push(server);
            done();
          });
        });
      Promise.all([listen('127.0.0.1'), listen('::1')])
        .then(open)
        .catch((error: unknown) => {
          reject(
            (error as NodeJS.ErrnoException).code === 'EADDRINUSE'
              ? new Error('Another Google sign-in is already open.')
              : (error as Error),
          );
        });
    });
  } finally {
    for (const server of servers) {
      server.close();
      server.closeAllConnections();
    }
  }
}
