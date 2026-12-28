import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import {
  AppMethods,
  outside,
  readOnlyOutside,
  type ApiMethod,
  type OutsideMethod,
} from '@nightwatch/shared';
import { toJsonSchema } from '@valibot/to-json-schema';
import { connectToDaemon } from './client.ts';

const methods = Object.keys(outside) as OutsideMethod[];
const toolName = (method: string) =>
  `nightwatch_${method.replaceAll(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)}`;

function inputSchema(method: OutsideMethod) {
  const schema = AppMethods[method];
  if (schema.type === 'undefined')
    return { type: 'object' as const, properties: {} };
  return {
    ...toJsonSchema(schema, { errorMode: 'ignore' }),
    type: 'object' as const,
  };
}

/**
 * Lets another AI tool look at Nightwatch and change how it is set up. It
 * can't approve what agents are waiting to do. That stays with the user.
 */
export function mcpServer(socket: string): McpServer {
  const own = new McpServer(
    { name: 'nightwatch', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );
  // Its tools are described with Valibot, which only the inner server takes.
  const { server } = own;
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: methods.map(method => ({
      name: toolName(method),
      description: outside[method],
      inputSchema: inputSchema(method),
      annotations: { readOnlyHint: readOnlyOutside.includes(method) },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const method = methods.find(each => toolName(each) === params.name);
    if (!method) throw new Error(`There is no tool ${params.name}.`);
    const client = await connectToDaemon(socket);
    try {
      const call = client.call as (
        method: ApiMethod,
        input?: unknown,
      ) => Promise<unknown>;
      const result = await call(
        method,
        AppMethods[method].type === 'undefined' ? undefined : params.arguments,
      );
      return {
        content: [
          { type: 'text', text: JSON.stringify(result ?? 'Done.', null, 2) },
        ],
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ type: 'text', text: (error as Error).message }],
      };
    } finally {
      client.close();
    }
  });
  return own;
}
