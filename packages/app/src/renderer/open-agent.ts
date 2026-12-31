import { createContext } from 'react';

/**
 * Goes to an agent's chat, from wherever it is mentioned. With a page, to where
 * that page is in the chat.
 */
export const OpenAgent = createContext<
  (agentId: string, pageId?: string) => void
>(() => undefined);
