import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { mcpServer } from './mcp-server.ts';
import { folders, sockets } from './paths.ts';

await mcpServer(sockets(folders().data).inspect).connect(
  new StdioServerTransport(),
);
