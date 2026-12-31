import type { CalendarDetails } from '@nightwatch/daemon';
import type { Schedule, Settings } from '@nightwatch/shared';
import { pageOf, type Harness } from '@nightwatch/testkit';
import { existsSync, readdirSync } from 'node:fs';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { runLive, type EvalCase, type EvalContext } from './runner.ts';
import {
  matchesSearch,
  savedFolder,
  savedPath,
  type SavedEval,
  type SavedMail,
} from './saved.ts';

const usage = `Usage: pnpm eval:run <name> [options]
       pnpm eval:run --list

Replays a saved eval with fake accounts, then opens the result in the app.

  --model <provider/id>   Use another model than the one it was saved with.
  --no-open               Only print the result.
  --list                  Show the saved evals.
`;

/** A saved eval can check itself: checks.ts exports a function like this. */
type Checks = (context: EvalContext & { agentId: string }) => Promise<void>;

const readJson = async <T>(path: string) =>
  JSON.parse(await readFile(path, 'utf8')) as T;

/** Puts the saved agents and accounts where a finished setup would be. */
async function fill(h: Harness, folder: string) {
  await h.setUpInbox();
  await h.api.finishSetup();
  await h.daemon.close();

  const agents = join(h.options.home, 'agents');
  await rm(agents, { recursive: true });
  await cp(join(folder, 'agents'), agents, { recursive: true });
  if (existsSync(join(folder, 'skills')))
    await cp(join(folder, 'skills'), join(h.options.home, 'skills'), {
      recursive: true,
    });
  for (const id of readdirSync(agents)) {
    const path = join(agents, id, 'schedule.json');
    if (!existsSync(path)) continue;
    // Only the replay should run, not whatever else was due at that time.
    const schedule = await readJson<Schedule>(path);
    const runs = schedule.runs.filter(({ kind }) => kind !== 'once');
    const paused =
      schedule.paused || runs.some(({ kind }) => kind !== 'nightly');
    await writeFile(path, JSON.stringify({ ...schedule, runs, paused }));
  }

  const settings = await readJson<Settings>(join(folder, 'settings.json'));
  const { gmail, calendar, servers } = settings.connections;
  if (servers.length)
    console.log(
      `Left out: ${servers.map(({ name }) => name).join(', ')}. Evals can’t reach your own servers.`,
    );
  // Exa needs a key, which stays in the Keychain.
  const { searchProvider, cloudSearchProvider } = settings;
  await writeFile(
    join(h.options.home, 'settings.json'),
    JSON.stringify({
      ...settings,
      model: null,
      searchProvider: searchProvider === 'exa' ? 'duckduckgo' : searchProvider,
      cloudSearchProvider:
        cloudSearchProvider === 'exa' ? 'duckduckgo' : cloudSearchProvider,
      connections: {
        ...settings.connections,
        gmail: gmail && { ...gmail, configPath: 'none' },
        calendar: calendar && { ...calendar, configPath: 'none' },
        servers: [],
      },
    }),
  );

  const { known, messages } = await readJson<SavedMail>(
    join(folder, 'mail.json'),
  );
  h.mail.inbox = messages;
  h.mail.known = new Set(known.map(address => address.toLowerCase()));
  const all = h.mail.list.bind(h.mail);
  const fresh = new Set(messages.filter(each => each.new).map(({ id }) => id));
  h.mail.list = async ({ since, query, page, size }) => {
    const { emails } = await all({ page: 1, size: h.mail.inbox.length });
    const matching = new Set(
      h.mail.inbox
        .filter(message => !query || matchesSearch(message, query))
        .map(({ id }) => id),
    );
    // What counted as new depended on earlier runs, which aren't replayed.
    const found = emails.filter(
      ({ id }) => matching.has(id) && (since === undefined || fresh.has(id)),
    );
    return pageOf(found, page, size);
  };
  h.calendar.events = await readJson<CalendarDetails[]>(
    join(folder, 'calendar.json'),
  );
}

async function savedCase(name: string): Promise<EvalCase> {
  const folder = savedPath(name);
  if (!existsSync(join(folder, 'eval.json')))
    throw new Error(`No eval called ${name}. See pnpm eval:run --list.`);
  const { agent, trigger, at, model } = await readJson<SavedEval>(
    join(folder, 'eval.json'),
  );
  return {
    name,
    start: at,
    realWeb: true,
    agent,
    model,
    prepare: h => fill(h, folder),
    async run(context) {
      const { harness: h, settle } = context;
      if (trigger.kind === 'run') await h.api.runAgent({ agentId: agent });
      else await h.api.send({ agentId: agent, text: trigger.text });
      await settle(`Replaying ${name}`);
      const { entries } = await h.api.conversation({ agentId: agent });
      const error = entries.findLast(entry => entry.kind === 'error');
      if (error) throw new Error(error.text);
      const checks = join(folder, 'checks.ts');
      if (existsSync(checks)) {
        const module = (await import(pathToFileURL(checks).href)) as {
          default: Checks;
        };
        await module.default({ ...context, agentId: agent });
      }
      const expected = await readFile(
        join(folder, 'expected.md'),
        'utf8',
      ).catch(() => '');
      if (expected.trim()) console.log(`\nExpected\n${expected.trim()}`);
    },
  };
}

async function main() {
  const {
    positionals: [name, ...extra],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      model: { type: 'string' },
      'no-open': { type: 'boolean', default: false },
      list: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.list) {
    const names = existsSync(savedFolder) ? readdirSync(savedFolder) : [];
    const evals = names.filter(each =>
      existsSync(join(savedFolder, each, 'eval.json')),
    );
    console.log(evals.join('\n') || 'None yet. See pnpm eval:save --help.');
    return;
  }
  if (values.help || !name || extra.length) {
    console.log(usage);
    if (!values.help) process.exitCode = 1;
    return;
  }
  const open = !values['no-open'];
  if (!(await runLive([await savedCase(name)], values.model, { open })))
    process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
