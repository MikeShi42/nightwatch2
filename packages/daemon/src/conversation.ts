import {
  conversationMessages,
  type ConversationView,
  type LiveState,
  type ToolCallState,
  type UsageState,
} from '@flue/sdk';
import {
  plural,
  type ChatEntry,
  type Conversation,
  type WorkStep,
} from '@nightwatch/shared';

/** Tokens this conversation has used in all. */
export function tokensUsed(view: ConversationView): number {
  const usage = view.docs['pi.usage'] as UsageState | undefined;
  const models: Record<string, { totalTokens: number }> = usage?.models ?? {};
  return Object.values(models).reduce((sum, use) => sum + use.totalTokens, 0);
}

/** Whether the user's own message set off what the agent is doing now. */
export function askedByUser(view: ConversationView | undefined): boolean {
  const last = view
    ? conversationMessages(view).findLast(({ type }) => type === 'user')
    : undefined;
  return last?.type === 'user' && last.message.kind !== 'signal';
}

const resultText = (tool: ToolCallState) =>
  tool.result?.content
    .flatMap(part => (part.type === 'text' ? [part.text] : []))
    .join('\n') ?? '';

const count = (value: unknown) => (Array.isArray(value) ? value.length : 0);

const siteOf = (url: unknown) =>
  URL.canParse(String(url))
    ? new URL(String(url)).hostname.replace(/^www\./, '')
    : 'a page';

function step(tool: ToolCallState): WorkStep {
  const { args } = tool;
  const failed = tool.result?.isError ?? false;
  const text = resultText(tool);
  const held = text.includes('Waiting for the user');
  const [title, note]: [string, string] = (() => {
    switch (tool.name) {
      case 'list_new_email':
        return ['Looked for new email', ''];
      case 'read_email':
        return [`Read ${plural(count(args.ids), 'email')}`, ''];
      case 'search_email':
        return [`Searched for “${String(args.words)}”`, ''];
      case 'draft_reply':
        return ['Saved a draft', ''];
      case 'archive_email':
        return [
          `Archive ${plural(count(args.ids), 'email')}`,
          held ? 'Asked you' : 'Done',
        ];
      case 'reply_email':
        return [
          `Send ${plural(count(args.replies), 'reply', 'replies')}`,
          held ? 'Asked you' : 'Done',
        ];
      case 'send_email':
        return ['Send an email', held ? 'Asked you' : 'Done'];
      case 'search_web':
        return [`Searched the web for “${String(args.words)}”`, ''];
      case 'open_page':
        return [`Read ${siteOf(args.url)}`, ''];
      case 'submit_form':
        return [
          `Fill in a form on ${siteOf(args.url)}`,
          held ? 'Asked you' : '',
        ];
      case 'see_agents':
        return ['Checked on your agents', ''];
      case 'run_agent':
        return ['Started a run', ''];
      case 'edit_instructions':
        return ['Change instructions', held ? 'Asked you' : 'Done'];
      case 'message_agent':
        return [`Messaged ${String(args.agent)}`, ''];
      case 'create_agent':
        return [
          `Create an agent called ${String(args.name)}`,
          held ? 'Asked you' : 'Done',
        ];
      case 'add_time':
        return ['Added a time to run', held ? 'Asked you' : ''];
      case 'remove_time':
        return ['Removed a time', held ? 'Asked you' : ''];
      case 'see_times':
        return ['Checked when it runs', ''];
      case 'task':
        return ['Handed work to a helper', ''];
      case 'tell_user':
      case 'ask_user':
      case 'report_problem':
        return ['Added to your list', String(args.title)];
      case 'clear_item':
        return ['Cleared something from your list', ''];
      case 'suggest':
        return ['Had an idea', String(args.title)];
      case 'save_memory':
        return ['Saved to memory', '1 line'];
      default:
        return [
          tool.name.replace(/^mcp__(.+?)__/, '$1: ').replaceAll('_', ' '),
          held ? 'Asked you' : '',
        ];
    }
  })();
  return {
    id: tool.callId,
    title,
    note: failed ? 'Didn’t work' : note,
    detail:
      tool.name === 'save_memory'
        ? String(args.note)
        : [Object.keys(args).length ? JSON.stringify(args, null, 2) : '', text]
            .filter(Boolean)
            .join('\n\n'),
    failed,
  };
}

const failures: Record<string, string> = {
  aborted: 'Stopped.',
  turn_limit: 'Stopped after too many steps without finishing.',
  no_model: 'The model isn’t available. Is Ollama running?',
};

/** Turns Flue's record of a conversation into what the app shows. */
export function toConversation(
  agentId: string,
  view: ConversationView | undefined,
): Conversation {
  if (!view) return { agentId, entries: [], busy: false, ideas: [], tokens: 0 };
  const entries: ChatEntry[] = [];
  let work: Extract<ChatEntry, { kind: 'work' }> | undefined;
  let cause: string | null = null;
  let ideas: string[] = [];
  /** Once Main has shown the list, anything more it says is noise. */
  let listShown = false;
  const close = (at: number) => {
    if (work) work.endedAt ??= at;
    work = undefined;
  };
  for (const message of conversationMessages(view)) {
    if (message.type === 'user') {
      const delivered = message.message;
      close(0);
      ideas = [];
      listShown = false;
      cause = null;
      if (delivered.kind === 'signal')
        cause = delivered.attributes?.cause ?? null;
      else
        entries.push({
          kind: 'user',
          id: message.id,
          text: delivered.body,
          at: 0,
        });
    } else if (message.type === 'assistant') {
      const at = message.message.timestamp;
      const lists: string[] = [];
      for (const tool of message.tools) {
        if (tool.name === 'publish_list') {
          const listId = /list:(\S+)/.exec(resultText(tool))?.[1];
          if (listId) lists.push(listId);
          continue;
        }
        if (tool.name === 'offer_next_steps') {
          if (
            tool.result &&
            !tool.result.isError &&
            Array.isArray(tool.args.ideas)
          )
            ideas = tool.args.ideas.map(String);
          continue;
        }
        if (!work) {
          work = {
            kind: 'work',
            id: `work-${message.id}`,
            cause,
            steps: [],
            tokens: 0,
            startedAt: at,
            endedAt: null,
          };
          entries.push(work);
        }
        work.steps.push(step(tool));
      }
      if (work) {
        work.tokens += message.message.usage.totalTokens;
        const last = message.tools.at(-1)?.result?.timestamp ?? at;
        if (!message.streaming) work.endedAt = Math.max(at, last);
      }
      const text = message.message.content
        .flatMap(part => (part.type === 'text' ? [part.text] : []))
        .join('')
        .trim();
      if (text && !listShown) {
        if (cause && !work)
          entries.push({ kind: 'note', id: `why-${message.id}`, text: cause });
        cause = null;
        entries.push({
          kind: 'agent',
          id: message.id,
          text,
          at,
          streaming: message.streaming,
        });
      }
      for (const listId of lists) {
        entries.push({ kind: 'list', id: `list-${listId}`, listId, at });
        listShown = true;
      }
    } else if (message.type === 'pi.compaction') {
      entries.push({
        kind: 'work',
        id: message.id,
        cause: null,
        steps: [
          {
            id: message.id,
            title: 'Shortened its working notes',
            note: '',
            detail:
              typeof message.message.content === 'string'
                ? message.message.content
                : JSON.stringify(message.message.content),
            failed: false,
          },
        ],
        tokens: 0,
        startedAt: message.message.timestamp,
        endedAt: message.message.timestamp,
      });
    }
  }
  const live = view.docs['pi.live'] as LiveState | undefined;
  const failure = live?.runFailure;
  if (failure && !live.run)
    entries.push({
      kind: 'error',
      id: 'failure',
      text:
        failures[failure.reason] ??
        `The model stopped with an error. ${typeof failure.detail === 'string' ? failure.detail : ''}`.trim(),
      at: 0,
    });
  return {
    agentId,
    entries,
    busy: live?.run !== undefined,
    ideas,
    tokens: tokensUsed(view),
  };
}
