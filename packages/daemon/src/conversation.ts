import { siteOf } from './web/address.ts';
import {
  inputWithoutMarks,
  withoutMarks,
  withSources,
  type SearchActivity,
} from './web/openai-search.ts';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import {
  conversationMessages,
  type ConversationView,
  type DeliveredMessageInput,
  type LiveState,
  type ToolCallState,
  type UsageState,
} from '@flue/sdk';
import {
  plural,
  skillTitle,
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

export const CUT_OFF = 'The reply ran out of room and was cut off.';

/** Whether the final message answering this request hit the length limit. */
export function wasCutOff(
  view: ConversationView,
  requestId: string | undefined,
): boolean {
  const messages = conversationMessages(view);
  // A long run can push its own request out of the view, which leaves -1.
  const asked = messages.findIndex(
    message => message.type === 'user' && message.requestId === requestId,
  );
  const after = messages.slice(asked + 1);
  // Several requests can wait together and share one answer.
  const answered = after.findIndex(({ type }) => type === 'assistant');
  const next = after.findIndex(
    ({ type }, at) => at > answered && type === 'user',
  );
  const last = after
    .slice(0, next === -1 ? undefined : next)
    .findLast(message => message.type === 'assistant');
  return last?.type === 'assistant' && last.message.stopReason === 'length';
}

const resultText = (tool: ToolCallState) =>
  withoutMarks(
    tool.result?.content
      .flatMap(part => (part.type === 'text' ? [part.text] : []))
      .join('\n') ?? '',
  );

/**
 * What a reply says. ChatGPT can send several messages in one reply, each with
 * a signature of its own, and they are paragraphs apart.
 */
const spoken = (content: AssistantMessage['content']) =>
  content
    .flatMap(part => (part.type === 'text' ? [part] : []))
    .map(({ text, textSignature }, index) =>
      index && textSignature?.includes('"id":"msg_') ? `\n\n${text}` : text,
    )
    .join('');

const count = (value: unknown) => (Array.isArray(value) ? value.length : 0);

function step(tool: ToolCallState): WorkStep {
  const { args } = tool;
  const failed = tool.result?.isError ?? false;
  // A call that ended without a result, such as one cut off, is done too.
  const underway = !tool.result && tool.status !== 'done';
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
      case 'search_events':
        return [`Searched the calendar for “${String(args.words)}”`, ''];
      case 'draft_reply':
        return ['Saved a draft', ''];
      case 'archive_email':
        return [
          `Archive ${plural(count(args.ids), 'email')}`,
          held ? 'Asked you' : 'Done',
        ];
      case 'unsubscribe_email':
        return [
          `Unsubscribe from ${plural(count(args.ids), 'sender')}`,
          held ? 'Asked you' : '',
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
      case 'remind_user':
        return ['Added to your list', String(args.title)];
      case 'clear_item':
        return ['Cleared something from your list', String(args.why)];
      case 'see_items':
        return ['Looked at your list', ''];
      case 'plan_items':
        return ['Worked out your replies', ''];
      case 'suggest':
        return ['Had an idea', String(args.title)];
      case 'save_memory':
        return ['Saved to memory', '1 line'];
      case 'run_code':
        return ['Worked something out with code', ''];
      case 'use_database':
        return ['Used its own database', ''];
      case 'build_tool':
        if (underway) return ['Building a tool', ''];
        return [
          `${text.startsWith('Saved') ? 'Built' : 'Tried to build'} a tool: ${String(args.title)}`,
          '',
        ];
      case 'build_component':
        if (underway) return ['Building a part for its pages', ''];
        return [
          `${text.startsWith('Saved') ? 'Built' : 'Tried to build'} a part for its pages: ${String(args.name)}`,
          '',
        ];
      case 'show_page':
        if (underway) return ['Making a page', ''];
        return ['Tried to make a page', 'Didn’t work'];
      case 'preview_component':
        return [`Looked at a part for its pages: ${String(args.name)}`, ''];
      case 'see_built':
        return ['Looked at what it built', ''];
      case 'activate_skill':
        return [`Used the ${skillTitle(String(args.name))} skill`, ''];
      case 'read_skill_resource':
        return ['Read more of a skill', ''];
      case 'search_skills':
        return ['Looked for a skill', ''];
      case 'read_skill':
        return [`Read the ${skillTitle(String(args.name))} skill`, ''];
      case 'create_skill':
        return [
          `Write a skill: ${skillTitle(String(args.name))}`,
          held ? 'Asked you' : 'Done',
        ];
      case 'change_skill':
      case 'delete_skill':
        return [
          `${tool.name === 'change_skill' ? 'Change' : 'Delete'} the ${skillTitle(String(args.name))} skill`,
          held ? 'Asked you' : 'Done',
        ];
      case 'choose_skills':
        return ['Choose an agent’s skills', held ? 'Asked you' : 'Done'];
      case 'see_settings':
        return ['Checked the settings', ''];
      case 'change_setting':
        return ['Changed a setting', held ? 'Asked you' : ''];
      case 'change_permission':
        return ['Change a permission', held ? 'Asked you' : ''];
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

const receipts = new Set([
  ...['change_setting', 'edit_instructions', 'change_permission'],
  ...['add_time', 'remove_time', 'choose_skills'],
  ...['create_skill', 'change_skill', 'delete_skill'],
]);

const messageTitleSuffix = ' sent a message';
const messageEnvelope = (sender: string) => ({
  intro: `${sender} asks: `,
  outro: `\nYour final answer goes back to ${sender}. Don’t message ${sender} yourself.`,
});

export function agentMessageSignal(
  sender: string,
  senderId: string,
  text: string,
): DeliveredMessageInput {
  const { intro, outro } = messageEnvelope(sender);
  return {
    kind: 'signal',
    type: 'message',
    body: intro + text + outro,
    attributes: { cause: sender + messageTitleSuffix, causeAgent: senderId },
  };
}

function receivedMessage(title: string, body: string) {
  if (!title.endsWith(messageTitleSuffix)) return;
  const sender = title.slice(0, -messageTitleSuffix.length);
  const { intro, outro } = messageEnvelope(sender);
  if (body.startsWith(intro) && body.endsWith(outro))
    return { sender, text: body.slice(intro.length, -outro.length) };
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
  search?: (id: string) => SearchActivity | undefined,
): Omit<Conversation, 'digests'> {
  if (!view)
    return {
      agentId,
      entries: [],
      busy: false,
      ideas: [],
      suggestion: null,
      tokens: 0,
    };
  const entries: ChatEntry[] = [];
  let work: Extract<ChatEntry, { kind: 'work' }> | undefined;
  let reason: Record<string, string> = {};
  let run: string | undefined;
  let ideas: string[] = [];
  /** ChatGPT says what a mark stands for once, then may use it again. */
  const marked: Record<string, string[]> = {};
  let suggestion: string | null = null;
  /** Once Main has shown the list, anything more it says is noise. */
  let listShown = false;
  const close = (at: number) => {
    if (work) work.endedAt ??= at;
    work = undefined;
  };
  // Flue leaves the time out of what the user said, but has it on record.
  const sentAt = new Map<number, number>(
    view.entries.map(({ id, model }) => [id, model?.[0]?.timestamp ?? 0]),
  );
  for (const message of conversationMessages(view)) {
    const before = entries.length;
    if (message.type === 'user') {
      const delivered = message.message;
      run = delivered.kind === 'signal' ? delivered.attributes?.run : undefined;
      close(0);
      ideas = [];
      suggestion = null;
      listShown = false;
      reason = {};
      if (delivered.kind === 'signal') {
        reason = delivered.attributes ?? {};
        const title = reason.cause ?? '';
        const request =
          delivered.type === 'message'
            ? receivedMessage(title, delivered.body)
            : undefined;
        if (request) {
          entries.push({
            kind: 'agent-message',
            id: message.id,
            direction: 'incoming',
            title,
            agentName: request.sender,
            text: request.text,
            ...(reason.causeAgent ? { causeAgent: reason.causeAgent } : {}),
            at: sentAt.get(message.entryId) ?? 0,
          });
          reason = {};
        } else if (delivered.type === 'run' && title) {
          // A run says so first, whatever comes of it. Other reasons wait for
          // something to show, because the agent may have nothing to say.
          entries.push({
            kind: 'note',
            id: `why-${message.id}`,
            text: title,
            at: sentAt.get(message.entryId) ?? 0,
          });
          reason = {};
        }
      } else
        entries.push({
          kind: 'user',
          id: message.id,
          text: delivered.body,
          at: sentAt.get(message.entryId) ?? 0,
        });
    } else if (message.type === 'assistant') {
      const at = message.message.timestamp;
      const { cause, causeAgent, causeDetails } = reason;
      const details = {
        ...(causeAgent ? { causeAgent } : {}),
        ...(causeDetails ? { causeDetails } : {}),
      };
      const lists: string[] = [];
      const pages: string[] = [];
      const changes: number[] = [];
      const addStep = (step: WorkStep) => {
        if (!work) {
          work = {
            kind: 'work',
            id: `work-${message.id}`,
            cause: cause ?? null,
            ...details,
            steps: [],
            tokens: 0,
            startedAt: at,
            endedAt: null,
          };
          entries.push(work);
        }
        work.steps.push(step);
      };
      const activity = message.message.responseId
        ? search?.(message.message.responseId)
        : undefined;
      activity?.steps.forEach(addStep);
      Object.assign(marked, activity?.marks);
      for (const given of message.tools) {
        const tool = { ...given, args: inputWithoutMarks(given.args) };
        if (tool.name === 'publish_list') {
          const listId = /list:(\S+)/.exec(resultText(tool))?.[1];
          if (listId) lists.push(listId);
          continue;
        }
        const said = tool.result?.isError ? '' : resultText(tool);
        const pageId =
          tool.name === 'show_page' && / page:(\S+)$/.exec(said)?.[1];
        if (pageId) {
          pages.push(pageId);
          continue;
        }
        // Only Nightwatch's own tools can say this.
        const change =
          receipts.has(tool.name) && / change:(\d+)$/.exec(said)?.[1];
        if (change) changes.push(Number(change));
        if (tool.name === 'offer_next_steps') {
          if (tool.result && !tool.result.isError) {
            const { ideas: others, message: next } = tool.args;
            ideas = Array.isArray(others) ? others.map(String) : [];
            suggestion = String(next).replace(/\s+/g, ' ').trim() || null;
          }
          continue;
        }
        addStep(step(tool));
        if (
          tool.name === 'message_agent' &&
          typeof tool.args.text === 'string'
        ) {
          const recipient =
            /^Sent to (.+)\. The answer will reach you later\./s.exec(
              said,
            )?.[1];
          if (recipient)
            entries.push({
              kind: 'agent-message',
              id: `message-${message.id}-${tool.callId}`,
              direction: 'outgoing',
              title: `Sent to ${recipient}`,
              agentName: recipient,
              text: tool.args.text,
              ...(typeof tool.args.agent === 'string'
                ? { causeAgent: tool.args.agent }
                : {}),
              at: tool.result?.timestamp ?? at,
            });
        }
      }
      if (work) {
        work.tokens += message.message.usage.totalTokens;
        const last = message.tools.at(-1)?.result?.timestamp ?? at;
        work.endedAt = message.streaming ? null : Math.max(at, last);
      }
      const text = withSources(
        spoken(message.message.content),
        marked,
        activity?.citations,
      );
      if (text && !listShown) {
        if (cause && !work)
          entries.push({
            kind: 'note',
            id: `why-${message.id}`,
            text: cause,
            ...details,
            at,
          });
        reason = {};
        entries.push({
          kind: 'agent',
          id: message.id,
          text,
          at,
          streaming: message.streaming,
        });
      }
      if (changes.length) {
        const last = entries.at(-1);
        // Changes made one after another share a receipt.
        if (last?.kind === 'receipt') last.changes.push(...changes);
        else
          entries.push({
            kind: 'receipt',
            id: `receipt-${message.id}`,
            changes,
            at,
          });
      }
      for (const pageId of pages)
        entries.push({ kind: 'page', id: `page-${pageId}`, pageId, at });
      for (const listId of lists) {
        entries.push({ kind: 'list', id: `list-${listId}`, listId, at });
        listShown = true;
      }
      if (message.message.stopReason === 'length') {
        // It was meant to follow a whole reply.
        suggestion = null;
        entries.push({
          kind: 'error',
          id: `cut-off-${message.id}`,
          text: CUT_OFF,
          at,
        });
      }
    } else if (message.type === 'pi.compaction') {
      entries.push({
        kind: 'work',
        id: message.id,
        cause: null,
        steps: [
          {
            id: message.id,
            title: 'Summarized earlier messages',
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
    if (run) for (const entry of entries.slice(before)) entry.run = run;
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
    // It was meant to follow a reply that never came.
    suggestion: failure && !live.run ? null : suggestion,
    tokens: tokensUsed(view),
  };
}
