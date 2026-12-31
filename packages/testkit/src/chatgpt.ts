import type { ScriptedModel } from './model.ts';

type Request = NonNullable<ScriptedModel['inspectRequest']>;

/**
 * What ChatGPT streams on a subscription. Finished items come one by one, and
 * the response at the end leaves them out.
 */
export async function emit(
  options: Parameters<Request>[0],
  model: Parameters<Request>[1],
  id: string,
  items: unknown[],
) {
  const events = [
    { type: 'response.created', response: { id, output: [] } },
    ...items.map((item, output_index) => ({
      type: 'response.output_item.done',
      item,
      output_index,
    })),
    {
      type: 'response.completed',
      response: { id, status: 'completed', output: [] },
    },
  ];
  for (const event of events)
    await options?.onProviderStreamEvent?.(event, model);
}

export const searched = (id: string, query: string, sources: string[]) => ({
  type: 'web_search_call',
  id,
  status: 'completed',
  action: {
    type: 'search',
    query,
    queries: [query],
    sources: sources.map(url => ({ type: 'url', url })),
  },
});

/** Its indexes count whole characters, so an emoji is one. */
export const wrote = (
  text: string,
  cited: { url: string; over?: string }[],
) => ({
  type: 'message',
  id: 'msg_1',
  status: 'completed',
  role: 'assistant',
  phase: 'commentary',
  content: [
    {
      type: 'output_text',
      text,
      annotations: cited.map(({ url, over = '' }) => {
        const start = Array.from(text.slice(0, text.indexOf(over))).length;
        return {
          type: 'url_citation',
          title: 'A page',
          url,
          start_index: start,
          end_index: start + Array.from(over).length,
        };
      }),
    },
  ],
});

/** How ChatGPT cites pages it found, for its own app. */
export const mark = (...refs: string[]) =>
  `\uE200cite${refs.map(ref => `\uE202${ref}`).join('')}\uE201`;
