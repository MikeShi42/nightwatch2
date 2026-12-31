import type { Provider } from '@earendil-works/pi-ai';
import {
  init,
  setProvider,
  useModel,
  usePersistentState,
  useSkill,
  useSubagent,
  useTool,
  type SkillDefinition,
  type ToolDefinition,
} from '@flue/runtime';
import { sqlite, start, type Flue } from '@flue/runtime/node';
import {
  FlueApiError,
  type AgentReply,
  type ConversationView,
  type DeliveredMessageInput,
  type FlueClient,
} from '@flue/sdk';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { wasCutOff } from './conversation.ts';
import { inputWithoutMarks, withoutMarks } from './web/openai-search.ts';

/** `cutOff` is set when the final message hit the length limit. Flue calls that done. */
export type Answer = AgentReply & { cutOff: boolean };

export interface AgentSetup {
  /** "provider/id", as Flue names it. */
  model: string;
  instructions: string;
  tools: ToolDefinition[];
  /** What it can load when its work calls for it. */
  skills: SkillDefinition[];
  /** Someone to hand reading to, so long texts stay out of the agent's own notes. */
  helper?: { instructions: string; tools: ToolDefinition[] } | undefined;
}

/** ChatGPT also writes its source marks in emails, notes and messages. */
const unmarked = (tool: ToolDefinition, ran?: () => void) => {
  const given = tool as unknown as {
    run: (call: { data: unknown }) => unknown;
  };
  return {
    ...tool,
    run: async (call: { data: unknown }) => {
      const result = await given.run({
        ...call,
        data: inputWithoutMarks(call.data),
      });
      ran?.();
      return result;
    },
  } as unknown as ToolDefinition;
};

/** These change what the agent itself can use, right in the middle of its work. */
const equips = new Set([
  'build_tool',
  'choose_skills',
  'change_skill',
  'delete_skill',
]);

/** One generous cap, so a confused model can't loop all night. */
const MAX_STEPS = 60;

/**
 * Runs every agent on Flue. They all share one function; the id picks the
 * files, so a new agent needs no build step.
 */
export class Agents {
  #folder: string;
  #changed: (agentId: string) => void;
  #flue: Flue | undefined;
  #clients = new Map<string, FlueClient>();
  #views = new Map<string, ConversationView>();
  #admitted = new Map<string, Promise<unknown>>();
  #stopWatching = new AbortController();
  #watching = new Map<string, Promise<void>>();
  #Worker: (props: { id: string }) => string;

  constructor(options: {
    folder: string;
    setup: (agentId: string) => AgentSetup;
    changed: (agentId: string) => void;
  }) {
    this.#folder = options.folder;
    this.#changed = options.changed;
    this.#Worker = function Worker({ id }) {
      const { model, instructions, tools, skills, helper } = options.setup(id);
      useModel(model, { maxTurns: MAX_STEPS });
      // Flue only looks at the files again once something it keeps has changed.
      const [, setEquipped] = usePersistentState('equipped', 0);
      for (const tool of tools)
        useTool(
          unmarked(
            tool,
            equips.has(tool.name)
              ? () => {
                  setEquipped(times => times + 1);
                }
              : undefined,
          ),
        );
      for (const skill of skills) useSkill(skill);
      if (helper)
        useSubagent({
          name: 'helper',
          description:
            'Reads and searches a lot of email and reports back in a few lines. It can’t change or send anything.',
          agent: () => {
            for (const tool of helper.tools) useTool(unmarked(tool));
            return helper.instructions;
          },
        });
      return instructions;
    };
  }

  async start() {
    this.#stopWatching = new AbortController();
    this.#flue = await start({
      agents: [this.#Worker],
      db: sqlite(this.#folder),
      providers: [],
    });
  }

  useProvider = (provider: Provider) => {
    setProvider(provider);
  };

  #client(agentId: string) {
    let client = this.#clients.get(agentId);
    if (!client) {
      client = init(this.#Worker, { id: agentId });
      this.#clients.set(agentId, client);
    }
    return client;
  }

  /** Loads a conversation from before, which also resumes unfinished work. */
  async open(agentId: string) {
    try {
      this.#views.set(agentId, await this.#client(agentId).view());
      this.#watch(agentId);
    } catch (error) {
      if (
        !(error instanceof FlueApiError) ||
        error.type !== 'agent_instance_not_found'
      )
        throw error;
    }
  }

  view = (agentId: string) => this.#views.get(agentId);
  busy = (agentId: string) =>
    this.#views.get(agentId)?.docs['pi.live']?.run !== undefined;

  #watch(agentId: string) {
    if (this.#watching.has(agentId)) return;
    const { signal } = this.#stopWatching;
    const follow = async () => {
      try {
        for await (const view of this.#client(agentId).watch({ signal })) {
          this.#views.set(agentId, view);
          this.#changed(agentId);
        }
      } catch (error) {
        if (!signal.aborted) throw error;
      }
    };
    this.#watching.set(
      agentId,
      follow().finally(() => this.#watching.delete(agentId)),
    );
  }

  /** Delivers a message and waits for the agent to finish with it. */
  async deliver(
    agentId: string,
    message: DeliveredMessageInput,
  ): Promise<Answer> {
    const client = this.#client(agentId);
    const admitted = client.dispatch({ message });
    this.#admitted.set(agentId, admitted);
    const receipt = await admitted;
    this.#watch(agentId);
    const reply = await client.read(receipt);
    const view = await client.view();
    this.#views.set(agentId, view);
    this.#changed(agentId);
    return {
      ...reply,
      text: withoutMarks(reply.text),
      cutOff: wasCutOff(view, reply.requestId),
    };
  }

  async stopWork(agentId: string) {
    // A stop pressed right after a start must not slip in ahead of it.
    await this.#admitted.get(agentId)?.catch(() => undefined);
    if (this.#admitted.has(agentId) || this.#views.has(agentId))
      await this.#client(agentId).abort();
  }

  async close() {
    this.#stopWatching.abort();
    await Promise.allSettled(this.#watching.values());
    await this.#flue?.stop();
    this.#flue = undefined;
    this.#clients.clear();
    this.#admitted.clear();
    this.#views.clear();
  }

  /** Forgets one conversation. Its id must never be used again. */
  eraseOne(agentId: string) {
    this.#clients.delete(agentId);
    this.#admitted.delete(agentId);
    this.#views.delete(agentId);
    // As Flue names them: a folder for the function, a file for each id.
    // Bundling can rename the function, so its name is read, not written here.
    const file = join(this.#folder, this.#Worker.name, `${agentId}.sqlite`);
    for (const end of ['', '-wal', '-shm', '-journal'])
      rmSync(`${file}${end}`, { force: true });
  }

  /** Forgets every conversation. */
  async erase() {
    await this.close();
    rmSync(this.#folder, { recursive: true, force: true });
    await this.start();
  }
}
