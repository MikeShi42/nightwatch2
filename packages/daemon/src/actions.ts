import type { Access, Permissions } from '@nightwatch/shared';

export type ActionGroup = 'Read-only' | 'Reversible' | 'Non-reversible';

export interface ConnectionInfo {
  name: string;
  actions: Record<string, { name: string; group: ActionGroup; about?: string }>;
}

/** Every action an agent can be allowed, asked about or denied. */
export const connections = {
  gmail: {
    name: 'Gmail',
    actions: {
      read: { name: 'Read messages', group: 'Read-only' },
      search: { name: 'Search', group: 'Read-only' },
      draft: { name: 'Write drafts', group: 'Reversible' },
      archive: { name: 'Archive', group: 'Reversible' },
      unsubscribe: {
        name: 'Unsubscribe from mailing lists',
        group: 'Non-reversible',
      },
      reply: { name: 'Reply in a thread you’re in', group: 'Non-reversible' },
      email_known: {
        name: 'Email people you’ve emailed before',
        group: 'Non-reversible',
      },
      email_new: { name: 'Email anyone else', group: 'Non-reversible' },
      delete: { name: 'Delete for good', group: 'Non-reversible' },
    },
  },
  calendar: {
    name: 'Google Calendar',
    actions: {
      see: { name: 'See events', group: 'Read-only' },
      guests: { name: 'See who is invited', group: 'Read-only' },
      add: { name: 'Add an event', group: 'Reversible' },
      move: { name: 'Move an event', group: 'Reversible' },
      answer: { name: 'Accept or decline', group: 'Reversible' },
      invite: { name: 'Send an invite', group: 'Non-reversible' },
    },
  },
  web: {
    name: 'Web',
    actions: {
      search: { name: 'Search', group: 'Read-only' },
      open: { name: 'Open public pages', group: 'Read-only' },
      submit: { name: 'Submit a form', group: 'Non-reversible' },
    },
  },
  agents: {
    name: 'Your agents',
    actions: {
      see: { name: 'See what every agent did', group: 'Read-only' },
      message: { name: 'Message other agents', group: 'Reversible' },
      run: { name: 'Start or pause a run', group: 'Reversible' },
      create_temporary: {
        name: 'Create temporary agents',
        group: 'Reversible',
        about: 'Agents with a last day, such as one for a trip.',
      },
      create_asked: {
        name: 'Create lasting agents you ask for',
        group: 'Reversible',
        about: 'Agents that stay until you archive them.',
      },
      create_unasked: {
        name: 'Create lasting agents you didn’t ask for',
        group: 'Reversible',
      },
      edit_instructions: {
        name: 'Edit instructions, skills and times',
        group: 'Reversible',
      },
      change_permissions: { name: 'Change permissions', group: 'Reversible' },
      settings: { name: 'Change Nightwatch’s settings', group: 'Reversible' },
      archive_temporary: {
        name: 'Archive temporary agents',
        group: 'Reversible',
        about:
          'Agents with a last day. They are also archived by themselves after it.',
      },
      archive_lasting: {
        name: 'Archive lasting agents',
        group: 'Reversible',
        about: 'Agents that have no last day, such as the ones you set up.',
      },
    },
  },
  skills: {
    name: 'Skills',
    actions: {
      see: { name: 'Find and read skills', group: 'Read-only' },
      create: {
        name: 'Write new skills',
        group: 'Reversible',
        about: 'A new skill does nothing until an agent is given it.',
      },
      change: {
        name: 'Change or delete skills',
        group: 'Reversible',
        about: 'This changes how every agent with the skill works.',
      },
    },
  },
  itself: {
    name: 'Itself',
    actions: {
      edit: {
        name: 'Edit its instructions, skills and times',
        group: 'Reversible',
      },
      remember: { name: 'Save memories', group: 'Reversible' },
      build: {
        name: 'Keep data and build its own tools and pages',
        group: 'Reversible',
      },
      more_access: { name: 'Ask for more access', group: 'Reversible' },
    },
  },
} as const satisfies Record<string, ConnectionInfo>;

/** These come with every agent. The rest are accounts and servers. */
export const housekeeping: readonly string[] = ['agents', 'skills', 'itself'];

type BuiltIn = keyof typeof connections;
/** A server the user added. */
export type ServerId = `mcp-${string}`;
export type ConnectionId = BuiltIn | ServerId;
export type ActionId =
  | {
      [
        C in BuiltIn
      ]: `${C}.${keyof (typeof connections)[C]['actions'] & string}`;
    }[BuiltIn]
  | `${ServerId}.${string}`;

/** "gmail.reply" is "reply" in "gmail". A server's own names may have dots. */
export function splitAction(id: string): { connection: string; name: string } {
  const at = id.indexOf('.');
  return { connection: id.slice(0, at), name: id.slice(at + 1) };
}

/** Every connection there is, with the servers the user added. */
export class Catalog {
  #servers: () => Record<string, ConnectionInfo>;

  constructor(servers: () => Record<string, ConnectionInfo>) {
    this.#servers = servers;
  }

  all = (): Record<string, ConnectionInfo> => ({
    ...connections,
    ...this.#servers(),
  });

  /** Every action's id. */
  ids = (): string[] =>
    Object.entries(this.all()).flatMap(([id, { actions }]) =>
      Object.keys(actions).map(name => `${id}.${name}`),
    );

  /** Splits an id, and refuses one that doesn't exist. */
  parse(id: string) {
    const { connection, name } = splitAction(id);
    const info = this.all()[connection];
    const known =
      info && Object.hasOwn(info.actions, name)
        ? info.actions[name]
        : undefined;
    if (!known) throw new Error(`There is no action ${id}.`);
    return { connection, name, words: known.name, group: known.group };
  }

  /** What an agent can do, in words, for its card and its own prompt. */
  describe(permissions: Permissions) {
    const words: Record<Access, string[]> = { allow: [], ask: [], deny: [] };
    for (const [id, { name: from, actions }] of Object.entries(this.all())) {
      if (!(id in permissions)) continue;
      for (const [action, { name }] of Object.entries(actions))
        words[accessTo(permissions, `${id}.${action}` as ActionId)].push(
          id.startsWith('mcp-') ? `${name} (${from})` : name,
        );
    }
    return words;
  }
}

/** The one place that decides. Anything not written down is denied. */
export function accessTo(permissions: Permissions, action: ActionId): Access {
  const { connection, name } = splitAction(action);
  const rules = permissions[connection];
  return rules?.on ? (rules.actions[name] ?? 'deny') : 'deny';
}

/** Whether "don't ask again" covers all of these people. */
export async function covered(
  permissions: Permissions,
  action: ActionId,
  people: string[],
  hasEmailed: (address: string) => Promise<boolean>,
): Promise<boolean> {
  const { connection, name } = splitAction(action);
  const rules = (permissions[connection]?.rules ?? []).filter(
    rule => rule.action === name,
  );
  if (!rules.length || !people.length) return false;
  const named = new Set(
    rules.flatMap(({ who }) => (who === 'known' ? [] : who)),
  );
  const known = rules.some(({ who }) => who === 'known');
  for (const person of people) {
    if (named.has(person.toLowerCase())) continue;
    if (!known || !(await hasEmailed(person))) return false;
  }
  return true;
}

export const order: Record<Access, number> = { allow: 0, ask: 1, deny: 2 };
export const strictest = (access: Access[]): Access =>
  access.reduce((a, b) => (order[b] > order[a] ? b : a), 'allow');

/** Whether one agent could do something the other can't. */
export const exceeds = (child: Permissions, parent: Permissions): boolean =>
  Object.entries(child).some(
    ([connection, { on, actions }]) =>
      on &&
      !['itself', 'skills'].includes(connection) &&
      Object.keys(actions).some(name => {
        const action = `${connection}.${name}` as ActionId;
        return order[accessTo(child, action)] < order[accessTo(parent, action)];
      }),
  );
