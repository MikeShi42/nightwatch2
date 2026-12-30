import * as v from 'valibot';
import { searchEvents } from './search.ts';
import type { SearchResult } from './web.ts';

const source = v.object({ url: v.string(), title: v.optional(v.string()) });
const webCall = v.object({
  type: v.literal('web_search_call'),
  status: v.literal('completed'),
  action: v.optional(v.object({ sources: v.optional(v.array(source)) })),
});
const citedText = v.object({
  type: v.literal('output_text'),
  text: v.string(),
  annotations: v.optional(v.array(v.unknown())),
});
const citation = v.object({
  type: v.literal('url_citation'),
  url: v.string(),
  title: v.optional(v.string()),
  start_index: v.optional(v.number()),
});
const message = v.object({
  type: v.literal('message'),
  content: v.array(v.unknown()),
});
const complete = v.object({
  type: v.literal('response.completed'),
  response: v.object({ output: v.array(v.unknown()) }),
});

/** Return the hosted tool's sources, with titles and context from its citations. */
function searchResults(body: string): SearchResult[] {
  for (const event of searchEvents(body)) {
    const completed = v.safeParse(complete, event);
    if (!completed.success) continue;
    const output = completed.output.response.output;
    const calls = output.flatMap(item => {
      const parsed = v.safeParse(webCall, item);
      return parsed.success ? [parsed.output] : [];
    });
    if (!calls.length) break;

    const found = new Map<string, SearchResult>();
    for (const item of output) {
      const row = v.safeParse(message, item);
      if (!row.success) continue;
      for (const part of row.output.content) {
        const paragraph = v.safeParse(citedText, part);
        if (!paragraph.success) continue;
        const { text, annotations = [] } = paragraph.output;
        for (const annotation of annotations) {
          const parsed = v.safeParse(citation, annotation);
          if (!parsed.success) continue;
          const { url, title, start_index: start } = parsed.output;
          if (found.has(url)) continue;
          const description =
            start === undefined
              ? ''
              : text
                  .slice(Math.max(0, start - 300), start)
                  .split('\n')
                  .at(-1)
                  ?.trim();
          found.set(url, { url, title: title || url, text: description ?? '' });
        }
      }
    }
    for (const call of calls)
      for (const { url, title } of call.action?.sources ?? [])
        if (!found.has(url))
          found.set(url, { url, title: title || url, text: '' });
    return [...found.values()];
  }
  throw new Error(
    'OpenAI didn’t complete a web search. Check that your model and ChatGPT plan allow it.',
  );
}

export async function openAiSearch(
  words: string,
  model: string,
  token: string,
  request = fetch,
): Promise<SearchResult[]> {
  const response = await request('https://api.openai.com/v1/responses', {
    method: 'POST',
    redirect: 'error',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'text/event-stream',
    },
    signal: AbortSignal.timeout(45_000),
    body: JSON.stringify({
      model,
      input: [
        {
          role: 'developer',
          content:
            'Search the public web for the query. List relevant results with a short description and citation for each.',
        },
        { role: 'user', content: words },
      ],
      tools: [{ type: 'web_search', search_context_size: 'low' }],
      tool_choice: 'required',
      include: ['web_search_call.action.sources'],
      store: false,
      stream: true,
    }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 401 || response.status === 403)
      throw new Error(
        'OpenAI didn’t allow web search with this ChatGPT connection. Check your plan or reconnect in Settings → Web search.',
      );
    throw new Error(`OpenAI search failed (HTTP ${response.status}).`);
  }
  return searchResults(await response.text());
}
