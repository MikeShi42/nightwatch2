import * as v from 'valibot';
import type { SearchResult } from './web.ts';

const TIMEOUT = 15_000;
export const SEARCH_RESULTS = 10;

/** Both Parallel MCP and OpenAI Responses can return server-sent JSON events. */
export function* searchEvents(body: string) {
  for (const block of body.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).replace(/^ /, ''))
      .join('\n');
    if (data && data !== '[DONE]') yield JSON.parse(data) as unknown;
  }
}

const hit = v.object({
  title: v.nullish(v.string()),
  url: v.string(),
  excerpts: v.optional(v.array(v.string())),
  highlights: v.optional(v.array(v.string())),
});
const hits = v.object({ results: v.array(hit) });
const parallelReply = v.object({
  id: v.literal(1),
  result: v.optional(
    v.object({
      isError: v.optional(v.boolean()),
      structuredContent: v.optional(v.unknown()),
      content: v.optional(
        v.array(v.object({ type: v.string(), text: v.optional(v.string()) })),
      ),
    }),
  ),
});

function results(provider: string, body: unknown): SearchResult[] {
  const parsed = v.safeParse(hits, body);
  if (!parsed.success)
    throw new Error(`${provider} returned unreadable search results.`);
  return parsed.output.results.map(({ title, url, excerpts, highlights }) => ({
    title: title?.trim() || url,
    url,
    text: (excerpts ?? highlights ?? []).join(' ').slice(0, 2000),
  }));
}

export async function parallelSearch(
  words: string,
  request = fetch,
): Promise<SearchResult[]> {
  const response = await request('https://search.parallel.ai/mcp', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT),
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'web_search',
        arguments: {
          objective: `Find relevant web pages for: ${words}`,
          search_queries: [words],
        },
      },
    }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Parallel search failed (HTTP ${response.status}).`);
  }
  const replies = response.headers
    .get('content-type')
    ?.includes('text/event-stream')
    ? searchEvents(await response.text())
    : [(await response.json()) as unknown];
  for (const reply of replies) {
    const parsed = v.safeParse(parallelReply, reply);
    if (!parsed.success) continue;
    const result = parsed.output.result;
    if (!result || result.isError)
      throw new Error('Parallel couldn’t complete the search.');
    const content = result.content?.find(part => part.type === 'text')?.text;
    return results(
      'Parallel',
      result.structuredContent ??
        (content ? (JSON.parse(content) as unknown) : undefined),
    );
  }
  throw new Error('Parallel returned unreadable search results.');
}

export async function exaSearch(
  words: string,
  key: string,
  request = fetch,
): Promise<SearchResult[]> {
  const response = await request('https://api.exa.ai/search', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT),
    headers: { 'content-type': 'application/json', 'x-api-key': key },
    body: JSON.stringify({
      query: words,
      numResults: SEARCH_RESULTS,
      contents: { highlights: true },
    }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 401 || response.status === 403)
      throw new Error(
        'Exa didn’t accept the API key. Update it in Connections → Web search.',
      );
    throw new Error(`Exa search failed (HTTP ${response.status}).`);
  }
  return results('Exa', await response.json());
}
