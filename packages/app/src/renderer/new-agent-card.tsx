import { AgentCard } from '@nightwatch/components';
import type { AgentDetail } from '@nightwatch/shared';
import { useEffect, useState } from 'react';
import { call, useView } from './store.ts';

export function NewAgentCard({
  agentId,
  onOpen,
}: {
  agentId: string;
  /** Goes to its chat, when this isn't it. */
  onOpen?: () => void;
}) {
  const { state } = useView();
  const [agent, setAgent] = useState<AgentDetail | null>(null);
  useEffect(() => {
    void call('agent', { agentId }).then(setAgent, () => undefined);
  }, [agentId, state]);
  return (
    agent && (
      <AgentCard
        icon={state?.agents.find(({ id }) => id === agentId)?.icon ?? ''}
        agent={agent}
        onOpen={onOpen}
        onSave={text => {
          void call('setInstructions', { agentId, text });
        }}
      />
    )
  );
}
