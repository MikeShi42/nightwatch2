import type { ApiMethod } from './protocol.ts';

/**
 * What another program on this Mac can do through the MCP server, in the words
 * it is offered with. Left out on purpose: anything that answers for the user
 * (approving, declining, chatting as them), sign-ins, keys, and what can't be
 * taken back, such as deleting an agent.
 */
export const outside = {
  state:
    'Everything on screen now: setup, agents, running work with tokens, held actions, the list, recent changes, settings and problems.',
  usage:
    'Tokens used by provider and by agent. days counts back from today, or null for all.',
  conversation: 'One agent’s conversation, with every tool call and result.',
  agent:
    'One agent’s instructions, memory, schedule, permissions in words, and the tools and components it built.',
  permissions: 'Everything one agent can and can’t do, by connection.',
  models: 'Every model there is to pick from, on this Mac and in the cloud.',
  whoUses: 'For each connection, the agents that have it switched on.',
  page: 'One page an agent made, with its parts and earlier looks.',
  updateSettings: 'Change Nightwatch’s settings. Pass only what changes.',
  chooseModel:
    'Pick the model every agent uses. It is downloaded first if it has to be.',
  cancelDownload: 'Stop the model download.',
  addModel: 'Add a model by its Hugging Face name, to download later.',
  setModelServer:
    'Use another server that speaks OpenAI’s API, or null for none.',
  createAgent: 'Create an agent from a description of its job.',
  archiveAgent:
    'Stop an agent and put it away. Its chat, memory and settings are kept.',
  restoreAgent:
    'Bring an archived agent back. Ids come from archived in nightwatch_state.',
  setInstructions: 'Replace an agent’s instructions with new text.',
  setMemory: 'Replace an agent’s memory with new text.',
  skills: 'Every skill agents can be given, and the folders they are found in.',
  skill: 'One skill with its instructions.',
  createSkill:
    'Write a skill: a method for a kind of work that agents load when they need it.',
  changeSkill:
    'Replace a skill’s description and instructions. One that isn’t the user’s own is copied first.',
  deleteSkill: 'Delete one of the user’s own skills.',
  switchSkill: 'Give an agent a skill, or take it away.',
  addSkillFolder: 'Find skills in another folder too. It is only read.',
  removeSkillFolder: 'Stop finding skills in a folder. The folder stays.',
  addTime: 'Add a time for an agent to run.',
  removeTime: 'Remove one of an agent’s times. Ids come from nightwatch_agent.',
  updateAgent:
    'Rename, pause or resume an agent, say what it does when the Mac is busy, or give it a last day.',
  setAccess:
    'Set what an agent may do: allow, ask or deny. Connections and actions come from nightwatch_permissions.',
  switchConnection: 'Switch a whole connection on or off for an agent.',
  forgetRule:
    'Drop a “don’t ask again” rule, by its place in nightwatch_permissions.',
  runAgent: 'Start an agent’s work now.',
  stop: 'Stop what an agent is doing.',
  undo: 'Undo one change. Ids come from changes in nightwatch_state.',
  useLook: 'Go back to an earlier look of a page.',
  restoreBuilt: 'Go back to an earlier version of a tool or component.',
  removeBuilt: 'Remove a tool or component an agent built.',
} as const satisfies Partial<Record<ApiMethod, string>>;

export type OutsideMethod = keyof typeof outside;

/** The ones that only look. */
export const readOnlyOutside: readonly OutsideMethod[] = [
  ...(['state', 'conversation', 'agent', 'permissions'] as const),
  ...(['models', 'whoUses', 'page', 'usage'] as const),
  ...(['skills', 'skill'] as const),
];
