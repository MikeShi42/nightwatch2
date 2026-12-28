import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';

/** A real MCP server on this machine, as a user might add. */
export async function tasksServer({ key }: { key?: string } = {}) {
  const calls: unknown[] = [];
  const mcp = () => {
    const server = new McpServer({
      name: 'tasks',
      title: 'Tasks',
      version: '1',
    });
    server.registerTool(
      'find.tasks',
      {
        title: 'Find tasks',
        description: 'Finds tasks.',
        inputSchema: { words: z.string() },
        annotations: { readOnlyHint: true },
      },
      input => {
        calls.push(['find', input]);
        return { content: [{ type: 'text', text: 'Fix the gate' }] };
      },
    );
    server.registerTool(
      'close_task',
      { description: 'Closes a task.', inputSchema: { id: z.number() } },
      input => {
        calls.push(['close', input]);
        return {
          isError: input.id === 13,
          content: [{ type: 'text', text: input.id === 13 ? 'Locked' : 'Ok' }],
        };
      },
    );
    return server;
  };
  const http = createServer((request, response) => {
    if (request.url !== '/mcp') {
      response.writeHead(404).end();
      return;
    }
    if (key && request.headers.authorization !== `Bearer ${key}`) {
      response.writeHead(401, { 'www-authenticate': 'Bearer' }).end();
      return;
    }
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    void mcp()
      .connect(transport)
      .then(() => transport.handleRequest(request, response));
  });
  await new Promise<void>(resolve => {
    http.listen(0, '127.0.0.1', resolve);
  });
  return {
    calls,
    address: `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`,
    async [Symbol.asyncDispose]() {
      http.closeAllConnections();
      await new Promise(resolve => http.close(resolve));
    },
  };
}
