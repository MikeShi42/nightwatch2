import type { Conversation, WorkStep } from '@nightwatch/shared';
import type { Harness } from '@nightwatch/testkit';

/** How long to stay quiet before saying that work is still going on. */
const quietFor = 10_000;

const describe = ({ title, note, failed }: WorkStep) =>
  failed || note === 'Asked you' ? `${title} (${note})` : title;

/**
 * Prints what agents do while this work runs, and a regular sign of life in
 * between. The harness must not restart meanwhile: that drops the subscription.
 */
export async function withProgress<T>(
  h: Harness,
  work: () => Promise<T>,
): Promise<T> {
  const started = performance.now();
  let printedAt = started;
  /** When each busy agent's conversation last changed. */
  const busy = new Map<string, number>();
  /** The last thing said about each step or reply. */
  const said = new Map<string, string>();

  const seconds = (since: number) =>
    Math.round((performance.now() - since) / 1000);
  const print = (text: string) => {
    printedAt = performance.now();
    console.log(`  [${seconds(started)} s] ${text}`);
  };
  const nameOf = (agentId: string) =>
    h.api.state().agents.find(({ id }) => id === agentId)?.name ?? agentId;
  const say = (agentId: string, id: string, text: string) => {
    const key = `${agentId}/${id}`;
    if (said.get(key) === text) return;
    said.set(key, text);
    print(`${nameOf(agentId)}: ${text}`);
  };

  const show = ({ agentId, entries, busy: working }: Conversation) => {
    if (working && !busy.has(agentId)) print(`${nameOf(agentId)}: Started`);
    for (const entry of entries) {
      // Until the model finishes asking for a step, its details are partial.
      if (entry.kind === 'work' && entry.endedAt !== null)
        for (const step of entry.steps) say(agentId, step.id, describe(step));
      else if (entry.kind === 'agent' && entry.streaming)
        say(agentId, entry.id, 'Writing a reply');
    }
    if (working) busy.set(agentId, performance.now());
    else if (busy.delete(agentId)) print(`${nameOf(agentId)}: Finished`);
  };

  const unsubscribe = h.daemon.subscribe(event => {
    if (event.type === 'conversation') show(event.conversation);
  });
  const timer = setInterval(() => {
    if (performance.now() - printedAt < quietFor) return;
    if (!busy.size) print('Still waiting');
    for (const [agentId, activeAt] of busy)
      print(
        `${nameOf(agentId)}: Still working, last activity ${seconds(activeAt)} s ago`,
      );
  }, 1000);
  try {
    return await work();
  } finally {
    clearInterval(timer);
    unsubscribe();
  }
}
