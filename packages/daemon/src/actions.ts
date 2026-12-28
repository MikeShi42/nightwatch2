import type { Access, Permissions } from '@nightwatch/shared';

export type ActionGroup = 'Read-only' | 'Reversible' | 'Non-reversible';

/** Every action an agent can be allowed, asked about or denied. */
export const connections = {
  gmail: {
    name: 'Gmail',
    actions: {
      read: { name: 'Read messages', group: 'Read-only' },
      search: { name: 'Search', group: 'Read-only' },
      draft: { name: 'Write drafts', group: 'Reversible' },
      archive: { name: 'Archive', group: 'Reversible' },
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
  agents: {
    name: 'Your agents',
    actions: {
      see: { name: 'See what every agent did', group: 'Read-only' },
      message: { name: 'Message other agents', group: 'Reversible' },
      run: { name: 'Start or pause a run', group: 'Reversible' },
      create_temporary: {
        name: 'Create temporary agents',
        group: 'Reversible',
      },
      create_asked: {
        name: 'Create lasting agents you ask for',
        group: 'Reversible',
      },
      create_unasked: {
        name: 'Create lasting agents you didn’t ask for',
        group: 'Reversible',
      },
      edit_instructions: {
        name: 'Edit instructions and times',
        group: 'Reversible',
      },
      change_permissions: { name: 'Change permissions', group: 'Reversible' },
      remove_temporary: {
        name: 'Remove temporary agents',
        group: 'Non-reversible',
      },
      remove_lasting: {
        name: 'Remove lasting agents',
        group: 'Non-reversible',
      },
    },
  },
  itself: {
    name: 'Itself',
    actions: {
      edit: { name: 'Edit its instructions and times', group: 'Reversible' },
      remember: { name: 'Save memories', group: 'Reversible' },
      more_access: { name: 'Ask for more access', group: 'Reversible' },
    },
  },
} as const satisfies Record<
  string,
  {
    name: string;
    actions: Record<string, { name: string; group: ActionGroup }>;
  }
>;

export type ConnectionId = keyof typeof connections;
export type ActionId = {
  [
    C in ConnectionId
  ]: `${C}.${keyof (typeof connections)[C]['actions'] & string}`;
}[ConnectionId];

/** The one place that decides. Anything not written down is denied. */
export function accessTo(permissions: Permissions, action: ActionId): Access {
  const [connection, name] = action.split('.') as [string, string];
  const rules = permissions[connection];
  return rules?.on ? (rules.actions[name] ?? 'deny') : 'deny';
}

/** Splits an id, and refuses one that doesn't exist. */
export function parseAction(id: string) {
  const [connection = '', name = ''] = id.split('.');
  const known = (
    connections as Record<
      string,
      { actions: Record<string, { name: string; group: ActionGroup }> }
    >
  )[connection]?.actions[name];
  if (!known) throw new Error(`There is no action ${id}.`);
  return { connection, name, words: known.name };
}

/** Whether "don't ask again" covers all of these people. */
export async function covered(
  permissions: Permissions,
  action: ActionId,
  people: string[],
  hasEmailed: (address: string) => Promise<boolean>,
): Promise<boolean> {
  const { connection, name } = parseAction(action);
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
      connection !== 'itself' &&
      Object.keys(actions).some(name => {
        const action = `${connection}.${name}` as ActionId;
        return order[accessTo(child, action)] < order[accessTo(parent, action)];
      }),
  );

/** What an agent can do, in words, for its card and its own prompt. */
export function describeAccess(permissions: Permissions) {
  const words: Record<Access, string[]> = { allow: [], ask: [], deny: [] };
  for (const [id, connection] of Object.entries(connections) as [
    string,
    { actions: Record<string, { name: string }> },
  ][]) {
    if (!(id in permissions)) continue;
    for (const [action, { name }] of Object.entries(connection.actions))
      words[accessTo(permissions, `${id}.${action}` as ActionId)].push(name);
  }
  return words;
}
