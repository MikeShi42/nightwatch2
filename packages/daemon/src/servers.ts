import {
  createMcpToolName,
  limitMcpContent,
  McpClient,
  McpHttpError,
  normalizeMcpInputSchema,
  StreamableHttpTransport,
  toMcpModelContent,
  type AuthProvider,
  type Tool,
} from '@earendil-works/pi-mcp';
import {
  completeMcpSignIn,
  createMcpAuthProvider,
  listenForLoopbackSignIn,
  McpOAuthAuthorizationRequiredError,
  startMcpSignIn,
  waitForLoopbackSignIn,
  type McpOAuthServerStore,
  type McpOAuthState,
  type OAuthChallenge,
} from '@earendil-works/pi-mcp/oauth';
import { MOST_NAME, MOST_TEXT, type OwnServer } from '@nightwatch/shared';
import type { ActionGroup, ConnectionInfo } from './actions.ts';
import type { Files } from './files.ts';
import type { Secrets } from './keychain.ts';
import type { KnownServer } from './known-servers.ts';
import type { Store } from './store.ts';
import { clip, type AnyTool } from './tool.ts';

const SIGN_IN_LIMIT = 10 * 60_000;

/** What is kept of a server's tool, so its permissions show while it's off. */
interface KnownTool {
  name: string;
  title: string;
  description: string;
  schema: Record<string, unknown>;
  group: ActionGroup;
}

/** The server wants a key, and has no sign-in page of its own. */
export class KeyNeeded extends Error {
  constructor(refused: boolean) {
    super(
      refused
        ? 'The server didn’t accept that key.'
        : 'This server needs a key. Paste one to add it.',
    );
  }
}

const groupOf = ({ annotations }: Tool): ActionGroup =>
  annotations?.readOnlyHint
    ? 'Read-only'
    : annotations?.destructiveHint === false
      ? 'Reversible'
      : 'Non-reversible';

/** An address the user typed, for a server they trust. */
export function serverUrl(address: string): string {
  const typed = address.trim();
  let url: URL;
  try {
    url = new URL(/^\w+:\/\//.test(typed) ? typed : `https://${typed}`);
  } catch {
    throw new Error('Enter an address, such as https://mcp.example.com.');
  }
  const here = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && here))
    throw new Error('Use an https address.');
  if (url.username || url.password)
    throw new Error('Leave the key out of the address.');
  return url.href;
}

/**
 * MCP servers the user added. What a server says about its own tools is shown,
 * but never trusted: every tool starts out asking.
 */
export class OwnServers {
  #files: Files;
  #store: Store;
  #known: readonly KnownServer[];
  #secrets: Secrets;
  #openPage: (url: string) => Promise<unknown>;
  #clients = new Map<string, Promise<McpClient>>();

  constructor(options: {
    files: Files;
    store: Store;
    known: readonly KnownServer[];
    secrets: Secrets;
    openPage: (url: string) => Promise<unknown>;
  }) {
    this.#files = options.files;
    this.#store = options.store;
    this.#known = options.known;
    this.#secrets = options.secrets;
    this.#openPage = options.openPage;
  }

  list = (): OwnServer[] => this.#files.settings().connections.servers;

  /** The built-in ones the user hasn't added. */
  offers = (): KnownServer[] => {
    const added = new Set(this.list().map(({ url }) => url));
    return this.#known.filter(({ url }) => !added.has(url));
  };

  #tools = (id: string) => this.#store.get<KnownTool[]>(`tools:${id}`, []);

  /** Its tools as permissions. */
  infos = (): Record<string, ConnectionInfo> =>
    Object.fromEntries(
      this.list().map(({ id, name }) => [
        id,
        {
          name,
          actions: Object.fromEntries(
            this.#tools(id).map(tool => [
              tool.name,
              { name: tool.title, group: tool.group },
            ]),
          ),
        },
      ]),
    );

  /** Adds a server, signing in first if it asks for that. */
  async add(address: string, key: string | undefined, signal: AbortSignal) {
    const url = serverUrl(address);
    if (this.list().some(server => server.url === url))
      throw new Error('That server is already here.');
    const id = `mcp-${Math.random().toString(36).slice(2, 8)}`;
    try {
      if (key) await this.#secrets.write(`${id}:key`, key);
      const client = await this.#signedIn(id, url, signal);
      try {
        const tools = await this.#learn(id, client);
        if (!tools) throw new Error('The server has no tools to offer.');
        const { serverInfo } = client;
        const host = new URL(url).hostname;
        const name = clip(
          this.#known.find(known => known.url === url)?.name ??
            serverInfo?.title ??
            serverInfo?.name ??
            host,
          MOST_NAME,
        );
        this.#files.updateSettings(settings => ({
          ...settings,
          connections: {
            ...settings.connections,
            servers: [...settings.connections.servers, { id, name, url }],
          },
        }));
      } finally {
        await client.close();
      }
    } catch (error) {
      await this.#forget(id);
      if (signal.aborted)
        throw new Error('The sign-in was cancelled.', { cause: error });
      throw error;
    }
  }

  async remove(id: string) {
    await this.#drop(id);
    this.#files.updateSettings(settings => ({
      ...settings,
      connections: {
        ...settings.connections,
        servers: settings.connections.servers.filter(each => each.id !== id),
      },
    }));
    await this.#forget(id);
  }

  async #forget(id: string) {
    this.#store.set(`tools:${id}`, []);
    await this.#secrets.write(`${id}:key`, undefined);
    await this.#secrets.write(`${id}:sign-in`, undefined);
  }

  async #learn(id: string, client: McpClient) {
    const tools = (await client.listTools())
      .filter(tool => tool.execution?.taskSupport !== 'required')
      .slice(0, 200);
    this.#store.set(
      `tools:${id}`,
      tools.map((tool): KnownTool => ({
        name: tool.name,
        title: clip(
          tool.title ??
            tool.annotations?.title ??
            tool.name.replaceAll(/[_-]+/g, ' '),
          MOST_NAME,
        ).replace(/^./, first => first.toUpperCase()),
        description: clip(tool.description ?? tool.name, MOST_TEXT),
        schema: normalizeMcpInputSchema(tool.inputSchema),
        group: groupOf(tool),
      })),
    );
    return tools.length;
  }

  #signInStore = (id: string): McpOAuthServerStore => ({
    load: async () => {
      const text = await this.#secrets.read(`${id}:sign-in`);
      return text ? (JSON.parse(text) as McpOAuthState) : undefined;
    },
    save: state => this.#secrets.write(`${id}:sign-in`, JSON.stringify(state)),
    // The daemon is the only program that uses these.
    withRefreshLock: work => work(),
  });

  /** One try. `asked` hears what the server wants, if it wants a sign-in. */
  async #connect(
    id: string,
    url: string,
    asked: (challenge: OAuthChallenge) => void = () => undefined,
  ): Promise<McpClient> {
    const key = await this.#secrets.read(`${id}:key`);
    const auth: AuthProvider = key
      ? { token: () => Promise.resolve(key) }
      : createMcpAuthProvider({
          serverUrl: url,
          store: this.#signInStore(id),
          settings: () => ({}),
          clientName: 'Nightwatch',
          onChallenge: asked,
        });
    const client = new McpClient({ name: 'nightwatch', version: '0.1.0' });
    try {
      await client.connect(
        new StreamableHttpTransport({ url, authProvider: auth }),
      );
      return client;
    } catch (error) {
      await client.close().catch(() => undefined);
      if (key && error instanceof McpHttpError && error.status === 401)
        throw new KeyNeeded(true);
      throw error;
    }
  }

  /** Connects, and opens the server's sign-in page if it has to. */
  async #signedIn(
    id: string,
    url: string,
    signal: AbortSignal,
  ): Promise<McpClient> {
    let challenge: OAuthChallenge | undefined;
    try {
      return await this.#connect(id, url, asked => (challenge = asked));
    } catch (error) {
      if (error instanceof KeyNeeded) throw error;
      if (!(error instanceof McpOAuthAuthorizationRequiredError))
        throw new Error(
          error instanceof McpHttpError
            ? `The server answered with an error (${error.status}). Is this its MCP address?`
            : 'Nothing at that address speaks MCP.',
          { cause: error },
        );
    }
    const store = this.#signInStore(id);
    const until = AbortSignal.any([signal, AbortSignal.timeout(SIGN_IN_LIMIT)]);
    const { callback, redirectUrl } = await listenForLoopbackSignIn({
      serverUrl: url,
      store,
      settings: {},
    });
    try {
      const signIn = {
        serverUrl: url,
        store,
        settings: {},
        clientName: 'Nightwatch',
        redirectUrl,
        signal: until,
        ...(challenge ? { challenge } : {}),
      };
      const started = await startMcpSignIn(signIn).catch(() => {
        // It has no sign-in page we can use, so a key is the only way in.
        throw new KeyNeeded(false);
      });
      if (started.kind === 'redirect') {
        if (!/^https?:/.test(started.authorizationUrl))
          throw new Error('The server’s sign-in page isn’t a web page.');
        await this.#openPage(started.authorizationUrl);
        const response = await waitForLoopbackSignIn({
          callback,
          authorization: started,
          signal: until,
        });
        await completeMcpSignIn({
          ...signIn,
          authorization: started,
          response,
        });
      }
    } finally {
      await callback.close();
    }
    return this.#connect(id, url);
  }

  #open(server: OwnServer): Promise<McpClient> {
    const open = this.#clients.get(server.id);
    if (open) return open;
    const connecting = this.#connect(server.id, server.url).then(
      client => {
        client.onClose(() => {
          if (this.#clients.get(server.id) === connecting)
            this.#clients.delete(server.id);
        });
        return client;
      },
      (error: unknown) => {
        this.#clients.delete(server.id);
        throw new Error(
          error instanceof McpOAuthAuthorizationRequiredError ||
            error instanceof KeyNeeded
            ? `${server.name} signed Nightwatch out. The user has to remove it in Connections and add it again.`
            : `${server.name} isn’t answering.`,
        );
      },
    );
    this.#clients.set(server.id, connecting);
    return connecting;
  }

  /** One call, made once. */
  async call(
    server: OwnServer,
    tool: string,
    input: Record<string, unknown>,
  ): Promise<string> {
    const client = await this.#open(server);
    let result;
    try {
      result = await client.callTool(tool, input);
    } catch (error) {
      throw new Error(
        `${server.name} didn’t confirm it, so it may or may not have happened. Don’t try it again. (${clip(error instanceof Error ? error.message : String(error), 2000)})`,
        { cause: error },
      );
    }
    const { content } = await limitMcpContent(
      await toMcpModelContent(server.name, result),
    );
    const text = content
      .map(part => (part.type === 'text' ? part.text : '(A picture.)'))
      .join('\n');
    if (result.isError)
      throw new Error(clip(text || 'It didn’t work.', MOST_TEXT));
    return text || 'Done.';
  }

  /** An agent's tools from one server, before any permission is checked. */
  tools(id: string): { action: string; tool: AnyTool }[] {
    const server = this.list().find(each => each.id === id);
    if (!server) return [];
    const taken = new Set<string>();
    return this.#tools(id).map(({ name, description, schema }) => {
      const full = createMcpToolName(server.name, name, each =>
        taken.has(each),
      );
      taken.add(full);
      return {
        action: name,
        tool: {
          name: full,
          description,
          input: asGiven(schema),
          run: ({ data }: { data: Record<string, unknown> }) =>
            this.call(server, name, data),
        } as unknown as AnyTool,
      };
    });
  }

  async #drop(id: string) {
    const open = this.#clients.get(id);
    this.#clients.delete(id);
    await (await open?.catch(() => undefined))?.close().catch(() => undefined);
  }

  async close() {
    await Promise.all([...this.#clients.keys()].map(id => this.#drop(id)));
  }
}

/** The server's own description of its input. The server checks it, not us. */
const asGiven = (schema: Record<string, unknown>) => ({
  '~standard': {
    version: 1,
    vendor: 'nightwatch',
    validate: (value: unknown) => ({ value }),
    jsonSchema: { input: () => schema, output: () => schema },
  },
});
