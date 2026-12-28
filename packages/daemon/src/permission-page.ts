import type { PermissionPage, Permissions } from '@nightwatch/shared';
import {
  accessTo,
  connections,
  parseAction,
  type ActionId,
  type ConnectionId,
} from './actions.ts';

const groups = ['Read-only', 'Reversible', 'Non-reversible'] as const;
/** These come with the app, so they have no switch. */
const builtIn: ConnectionId[] = ['agents', 'itself'];

/** Everything an agent can and can't do, for the Permissions page. */
export function permissionPage(input: {
  agentId: string;
  name: string;
  permissions: Permissions;
  /** Connected accounts, with what to show beside them. */
  accounts: Partial<Record<ConnectionId, string>>;
  /** Another agent that has this connection, for "Main asks Inbox". */
  whoHas: (connection: ConnectionId) => string | undefined;
}): PermissionPage {
  const { agentId, name, permissions, accounts, whoHas } = input;
  const ids = (Object.keys(connections) as ConnectionId[]).filter(
    id => id in accounts || builtIn.includes(id),
  );
  // What Main is for comes first on its page, and accounts on the others.
  if (agentId === 'main')
    ids.sort(
      (a, b) => Number(builtIn.includes(b)) - Number(builtIn.includes(a)),
    );
  return {
    connections: ids.map(id => {
      const canSwitch = !builtIn.includes(id);
      const on = !canSwitch || (permissions[id]?.on ?? false);
      const other = agentId === 'main' ? whoHas(id) : undefined;
      const actions = Object.entries(
        connections[id].actions as Record<
          string,
          { name: string; group: string }
        >,
      );
      return {
        id,
        name: id === 'itself' ? `${name} itself` : connections[id].name,
        note: on
          ? (accounts[id] ?? '')
          : other
            ? `Off. ${name} asks ${other}.`
            : `Off. ${name} can’t see or use it.`,
        on,
        canSwitch,
        groups: on
          ? groups.flatMap(group => {
              const own = actions.filter(
                ([, action]) => action.group === group,
              );
              return own.length
                ? [
                    {
                      name: group,
                      actions: own.map(([key, action]) => ({
                        id: key,
                        name: action.name,
                        access: accessTo(
                          permissions,
                          `${id}.${key}` as ActionId,
                        ),
                      })),
                    },
                  ]
                : [];
            })
          : [],
      };
    }),
    rules: allRules(permissions).map(({ connection, rule }) => ({
      text: `${parseAction(`${connection}.${rule.action}`).words}: ${rule.who === 'known' ? 'anyone you’ve emailed before' : rule.who.join(', ')}`,
    })),
  };
}

const allRules = (permissions: Permissions) =>
  Object.entries(permissions).flatMap(([connection, { rules = [] }]) =>
    rules.map(rule => ({ connection, rule })),
  );

/** The same permissions without the rule at this place on the page. */
export function withoutRule(permissions: Permissions, index: number) {
  const found = allRules(permissions)[index];
  if (!found) throw new Error('That is already gone.');
  return Object.fromEntries(
    Object.entries(permissions).map(([id, connection]) => [
      id,
      {
        ...connection,
        ...(connection.rules && {
          rules: connection.rules.filter(rule => rule !== found.rule),
        }),
      },
    ]),
  );
}
