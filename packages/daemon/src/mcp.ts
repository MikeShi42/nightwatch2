import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { ApiMethod } from '@nightwatch/shared';
import { z } from 'zod';
import { connectToDaemon } from './client.ts';
import { folders, sockets } from './paths.ts';

/** Lets another AI tool look at Nightwatch. It can't change or approve anything. */
const server = new McpServer({ name: 'nightwatch', version: '0.1.0' });

async function ask(method: ApiMethod, input?: unknown) {
  const client = await connectToDaemon(sockets(folders().data).inspect);
  try {
    const call = client.call as (m: ApiMethod, i?: unknown) => Promise<unknown>;
    const result = await call(method, input);
    return {
      content: [
        { type: 'text' as const, text: JSON.stringify(result, null, 2) },
      ],
    };
  } finally {
    client.close();
  }
}

const readOnly = { annotations: { readOnlyHint: true } };
const agent = { agentId: z.string().describe('Such as main or inbox') };
server.registerTool(
  'nightwatch_state',
  {
    description:
      'Everything on screen now: setup, agents, running work with tokens, held actions, the list, last night and problems.',
    ...readOnly,
  },
  () => ask('state'),
);
server.registerTool(
  'nightwatch_conversation',
  {
    description: 'One agent’s conversation, with every tool call and result.',
    inputSchema: agent,
    ...readOnly,
  },
  input => ask('conversation', input),
);
server.registerTool(
  'nightwatch_agent',
  {
    description: 'One agent’s instructions, memory, schedule and permissions.',
    inputSchema: agent,
    ...readOnly,
  },
  input => ask('agent', input),
);

await server.connect(new StdioServerTransport());
