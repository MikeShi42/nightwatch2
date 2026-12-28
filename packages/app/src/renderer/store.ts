import type {
  ApiInput,
  ApiMethod,
  ApiOutput,
  AppState,
  Conversation,
} from '@nightwatch/shared';
import { useEffect, useSyncExternalStore } from 'react';
import type { Bridge } from '../main/preload.ts';

declare global {
  interface Window {
    nightwatch: Bridge;
  }
}

interface View {
  state: AppState | null;
  conversations: Partial<Record<string, Conversation>>;
  /** Why the background program can't be reached. */
  lost: string | null;
}

let view: View = { state: null, conversations: {}, lost: null };
const listeners = new Set<() => void>();
const update = (change: Partial<View>) => {
  view = { ...view, ...change };
  for (const listener of listeners) listener();
};

export async function call<M extends ApiMethod>(
  method: M,
  ...input: ApiInput<M> extends undefined ? [] : [ApiInput<M>]
): Promise<ApiOutput<M>> {
  const answer = await window.nightwatch.call(method, input[0]);
  if (answer.error !== undefined) throw new Error(answer.error);
  return answer.result as ApiOutput<M>;
}

export async function connect() {
  try {
    update({ state: await call('state'), lost: null });
  } catch (error) {
    update({ lost: (error as Error).message });
  }
}

export function listen() {
  window.nightwatch.onEvent(event => {
    if (event.type === 'state') update({ state: event.state });
    else
      update({
        conversations: {
          ...view.conversations,
          [event.conversation.agentId]: event.conversation,
        },
      });
  });
  // The daemon may have been updated or restarted. Connecting starts it again.
  window.nightwatch.onLost(() => {
    update({ conversations: {} });
    void connect();
  });
  void connect();
}

export const useView = () =>
  useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => view,
  );

export function useConversation(agentId: string): Conversation | undefined {
  const conversation = useView().conversations[agentId];
  const missing = conversation === undefined;
  useEffect(() => {
    if (!missing) return;
    void call('conversation', { agentId }).then(
      loaded => {
        if (!view.conversations[agentId])
          update({
            conversations: { ...view.conversations, [agentId]: loaded },
          });
      },
      () => undefined,
    );
  }, [agentId, missing]);
  return conversation;
}

export const forgetConversations = () => {
  update({ conversations: {} });
};
