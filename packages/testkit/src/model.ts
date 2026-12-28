import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import type { Message } from '@earendil-works/pi-ai';
import type { ModelSource } from '@nightwatch/daemon';

type Args = Parameters<typeof fauxToolCall>[1];
export type Reply = string | { call: string; args?: Args }[];

/** What the model is told to do next. `seen` is the newest thing it was shown. */
export interface Turn {
  system: string;
  seen: string;
  tools: string[];
}
export type Script = (turn: Turn) => Reply | Promise<Reply>;

/**
 * A model that follows a script per agent. An agent with nothing scripted
 * answers "OK.", so a forgotten turn can't hang a test.
 */
export class ScriptedModel implements ModelSource {
  turns: Turn[] = [];
  #scripts = new Map<string, (Reply | Script)[]>();
  #gates: { reached: () => void; open: Promise<void> }[] = [];
  #faux = fauxProvider({
    provider: 'ollama',
    models: [{ id: 'test-model', contextWindow: 32_768 }],
  });

  constructor() {
    this.#arm();
  }

  /** `agent` is matched against the name in the agent's instructions. */
  script(agent: string, ...replies: (Reply | Script)[]) {
    this.#scripts.set(agent, [...(this.#scripts.get(agent) ?? []), ...replies]);
  }

  /** What a helper says. Helpers have no name of their own. */
  helper(...replies: (Reply | Script)[]) {
    this.script('a helper', ...replies);
  }

  /** Holds the next model call until `open()`, so a test can look mid-run. */
  pause() {
    const reached = Promise.withResolvers<void>();
    const open = Promise.withResolvers<void>();
    this.#gates.push({ reached: reached.resolve, open: open.promise });
    return { reached: reached.promise, open: open.resolve };
  }

  unused() {
    return [...this.#scripts].flatMap(([agent, left]) =>
      left.length ? [`${agent}: ${left.length}`] : [],
    );
  }

  #arm() {
    this.#faux.appendResponses([
      async context => {
        this.#arm();
        const gate = this.#gates.shift();
        if (gate) {
          gate.reached();
          await gate.open;
        }
        const turn = describe(context);
        this.turns.push(turn);
        const agent = [...this.#scripts.keys()].find(name =>
          turn.system.includes(
            name === 'a helper' ? 'You are a helper for' : `You are ${name},`,
          ),
        );
        const next = agent ? this.#scripts.get(agent)?.shift() : undefined;
        const reply =
          typeof next === 'function' ? await next(turn) : (next ?? 'OK.');
        return typeof reply === 'string'
          ? fauxAssistantMessage(reply)
          : fauxAssistantMessage(
              reply.map(({ call, args }) => fauxToolCall(call, args ?? {})),
              { stopReason: 'toolUse' },
            );
      },
    ]);
  }

  list() {
    return Promise.resolve([
      {
        provider: 'ollama' as const,
        id: 'test-model',
        label: 'Test model',
        size: 5e9,
      },
    ]);
  }

  /** Set to the reason the model can't be loaded right now. */
  unavailable: string | null = null;

  open() {
    if (this.unavailable) return Promise.reject(new Error(this.unavailable));
    return Promise.resolve(this.#faux.provider);
  }
}

/** The prompt and tools as they stand, after every change made on the way. */
function describe({ messages }: { messages: Message[] }): Turn {
  const text = (value: unknown): string =>
    typeof value === 'string' ? value : JSON.stringify(value ?? '');
  const sections = new Map<string, string | null>();
  const tools = new Set<string>();
  for (const message of messages) {
    if (message.role !== 'system') continue;
    for (const [name, section] of Object.entries(message.sections ?? {}))
      sections.set(name, section);
    for (const { name } of message.toolsRemoved ?? []) tools.delete(name);
    for (const { name } of message.toolsAdded ?? []) tools.add(name);
  }
  return {
    system: [...sections.values()].filter(Boolean).join('\n'),
    seen: text(messages.filter(m => m.role !== 'system').at(-1)?.content),
    tools: [...tools],
  };
}
