import { createContext } from 'react';

/** Goes to an agent's chat, from wherever it is mentioned. */
export const OpenAgent = createContext<(agentId: string) => void>(
  () => undefined,
);
