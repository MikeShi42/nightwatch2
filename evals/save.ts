import { connectToDaemon } from '@nightwatch/daemon/client';
import { folders, sockets } from '@nightwatch/daemon/paths';
import type { ChatEntry, Settings } from '@nightwatch/shared';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import {
  emailSeen,
  eventsSeen,
  savedPath,
  turnsOf,
  type SavedEval,
  type SavedMail,
  type Turn,
} from './saved.ts';

const usage = `Usage: pnpm eval:save
       pnpm eval:save <agent> <name> [--turn <number>]
       pnpm eval:save <agent> --list

Saves an agent from your Nightwatch, with something it was asked to do and the
email and events it saw, as a private eval. Nothing in Nightwatch changes.
Alone, it lists your agents. Use an agent's name as the app shows it, or its id.

  --list            Show what the agent was asked to do, oldest first.
  --turn <number>   Which of those to save (default: the latest).
`;

const oneLine = (turn: Turn) => {
  const what =
    turn.trigger.kind === 'run'
      ? 'Run'
      : `${turn.trigger.from}: ${turn.trigger.text.replaceAll(/\s+/g, ' ')}`;
  const when = new Date(turn.at).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return `${when}  ${what.length > 90 ? `${what.slice(0, 89)}…` : what}`;
};

/** What the agent did at the time, to hold the replay against. */
function transcript(entries: readonly ChatEntry[]) {
  return entries
    .flatMap(entry => {
      if (entry.kind === 'work')
        return entry.steps.map(
          step =>
            `- ${step.failed ? 'FAILED ' : ''}${step.title}${step.note ? ` (${step.note})` : ''}`,
        );
      if (entry.kind === 'user') return [`**You:** ${entry.text}`];
      if (entry.kind === 'agent') return [`**Agent:** ${entry.text}`];
      if (entry.kind === 'agent-message')
        return [`**${entry.title}:** ${entry.text}`];
      if (entry.kind === 'note' || entry.kind === 'error')
        return [`**${entry.kind}:** ${entry.text}`];
      return [`*Showed a ${entry.kind}*`];
    })
    .join('\n\n');
}

async function readAgent(wanted: string | undefined) {
  const { data } = folders();
  const client = await connectToDaemon(sockets(data).inspect).catch(() => {
    throw new Error('Open Nightwatch first, so its conversations can be read.');
  });
  try {
    const { agents } = await client.call('state');
    const list = agents.map(({ id, name }) => `  ${name} (${id})`).join('\n');
    if (!wanted) {
      console.log(`Your agents:\n${list}`);
      return;
    }
    const agent =
      agents.find(({ id }) => id === wanted) ??
      agents.find(({ name }) => name.toLowerCase() === wanted.toLowerCase());
    if (!agent) throw new Error(`Pick one of your agents:\n${list}`);
    return await client.call('conversation', { agentId: agent.id });
  } finally {
    client.close();
  }
}

async function main() {
  const {
    positionals: [wanted, name, ...extra],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      list: { type: 'boolean' },
      turn: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || extra.length || (wanted && !name && !values.list)) {
    console.log(usage);
    if (!values.help) process.exitCode = 1;
    return;
  }
  const conversation = await readAgent(wanted);
  if (!conversation) return;
  const { agentId, entries, busy } = conversation;
  const turns = turnsOf(entries);
  if (values.list || !name) {
    turns.forEach((turn, index) => {
      console.log(`${String(index + 1).padStart(3)}  ${oneLine(turn)}`);
    });
    if (!turns.length) console.log('It hasn’t been asked to do anything yet.');
    return;
  }
  const folder = savedPath(name);
  if (existsSync(folder))
    throw new Error(`There is already an eval called ${name}.`);
  const turn = turns[values.turn ? Number(values.turn) - 1 : turns.length - 1];
  if (!turn)
    throw new Error(
      turns.length
        ? `Pick a turn from 1 to ${turns.length}. See --list.`
        : 'It hasn’t been asked to do anything yet, so there is nothing to replay.',
    );
  if (busy && turn === turns.at(-1))
    throw new Error('It’s still working. Wait for it to finish.');

  const { home } = folders();
  const settings = JSON.parse(
    await readFile(join(home, 'settings.json'), 'utf8'),
  ) as Settings;
  const saved: SavedEval = {
    agent: agentId,
    trigger: turn.trigger,
    at: new Date(turn.at).toISOString(),
    model: settings.model,
  };
  const mail: SavedMail = { known: [], messages: emailSeen(entries, turn) };
  const events = eventsSeen(entries, turn);
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  const write = (file: string, text: string) =>
    writeFile(join(folder, file), text, { mode: 0o600 });
  await mkdir(folder, { recursive: true, mode: 0o700 });
  try {
    await cp(join(home, 'agents'), join(folder, 'agents'), { recursive: true });
    if (existsSync(join(home, 'skills')))
      await cp(join(home, 'skills'), join(folder, 'skills'), {
        recursive: true,
      });
    await write('eval.json', json(saved));
    await write('settings.json', json({ ...settings, model: null }));
    await write('mail.json', json(mail));
    await write('calendar.json', json(events));
    await write(
      'original.md',
      `${transcript(entries.slice(turn.from, turn.to))}\n`,
    );
    await write('expected.md', '');
  } catch (error) {
    // Half an eval would only confuse. This folder was made just above.
    await rm(folder, { recursive: true, force: true });
    throw error;
  }

  const bare = mail.messages.filter(({ text }) => !text).length;
  const place = relative(process.cwd(), folder);
  console.log(`Saved ${place}

  ${oneLine(turn)}
  ${mail.messages.length} emails${bare ? ` (${bare} never opened, so without their text)` : ''}, ${events.length} events

Write what it should have done in ${place}/expected.md, then:
  pnpm eval:run ${name}`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
