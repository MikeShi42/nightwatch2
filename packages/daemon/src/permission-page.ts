import type { PermissionPage, Permissions } from '@nightwatch/shared';
import {
  accessTo,
  housekeeping,
  type ActionId,
  type Catalog,
} from './actions.ts';

const groups = ['Read-only', 'Reversible', 'Non-reversible'] as const;

/** Everything an agent can and can't do, for the Permissions page. */
export function permissionPage(input: {
  agentId: string;
  name: string;
  permissions: Permissions;
  catalog: Catalog;
  /** Connected accounts, with what to show beside them. */
  accounts: Record<string, string>;
  /** Another agent that has this connection, for "Main asks Inbox". */
  whoHas: (connection: string) => string | undefined;
}): PermissionPage {
  const { agentId, name, permissions, catalog, accounts, whoHas } = input;
  const connections = Object.entries(catalog.all()).filter(
    ([id]) => id in accounts || housekeeping.includes(id),
  );
  // What Main is for comes first on its page, and accounts on the others.
  if (agentId === 'main')
    connections.sort(
      ([a], [b]) =>
        Number(housekeeping.includes(b)) - Number(housekeeping.includes(a)),
    );
  return {
    connections: connections.map(([id, info]) => {
      // What comes with the app has no switch.
      const canSwitch = !housekeeping.includes(id);
      const on = !canSwitch || (permissions[id]?.on ?? false);
      const other = agentId === 'main' ? whoHas(id) : undefined;
      const actions = Object.entries(info.actions);
      return {
        id,
        name: id === 'itself' ? `${name} itself` : info.name,
        note: on
          ? (accounts[id] ?? '')
          : other
            ? `Off. ${name} asks ${other}.`
            : id === 'web' && agentId === 'main'
              ? `Off. ${name} hands this to other agents.`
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
                        ...('about' in action && { about: action.about }),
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
      text: `${catalog.parse(`${connection}.${rule.action}`).words}: ${rule.who === 'known' ? 'anyone you’ve emailed before' : rule.who.join(', ')}`,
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
