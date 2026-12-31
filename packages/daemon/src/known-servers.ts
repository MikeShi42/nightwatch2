/** An MCP server on offer in Connections, ready to connect. */
export interface KnownServer {
  /** What it's called here, whatever it calls itself. */
  name: string;
  /** One line on what it's for. */
  note: string;
  /** Its MCP address. It signs in or asks for a key by itself. */
  url: string;
}

/**
 * The servers built in. To add one, add it here: Connections, setup, search
 * and permissions all follow from this list.
 */
export const knownServers: readonly KnownServer[] = [
  {
    name: 'Monarch',
    note: 'Your accounts, budgets and spending. Asks before each thing it does.',
    url: 'https://api.monarch.com/mcp',
  },
];
