import type { Form, FormValues } from './form.ts';
import type {
  Access,
  AgentIconValue,
  CloudSearchProvider,
  ModelEffort,
  ModelPlace,
  ModelRef,
  NavMode,
  NewTime,
  SearchProvider,
} from './config.ts';
import type { MadeKind, PageView } from './made.ts';
import type { SkillDetail, SkillList } from './skills.ts';

/** What the daemon tells the app. The app draws this and keeps no truth of its own. */

export type SetupStage =
  'model' | 'job' | 'connect' | 'agent' | 'running' | 'done';

export interface AgentSummary {
  id: string;
  name: string;
  icon: AgentIconValue;
  running: boolean;
  /** It answered, and the user hasn't looked. */
  unread: boolean;
  temporary: boolean;
  paused: boolean;
  /** How often it runs. `short` is empty when it runs only when asked. */
  schedule: { short: string; full: string };
}

export interface ArchivedAgent {
  id: string;
  name: string;
  icon: AgentIconValue;
  archivedAt: number;
}

export interface RunProgress {
  runId: string;
  agentId: string;
  label: string;
  done: number;
  /** Null while the agent has not found out how much there is. */
  total: number | null;
  tokens: number;
  startedAt: number;
}

export type HeldStatus =
  | 'pending'
  | 'executing'
  | 'done'
  | 'declined'
  | 'replaced'
  /** Taken off the list by an agent or by time, not by the user. */
  | 'cleared'
  | 'failed'
  /** The app stopped while this was being carried out, so it may have happened. */
  | 'uncertain';

/** What the user wants done with one thing on the list, however they said it. */
export type Reply =
  | { does: 'approve'; edits: Record<string, string> }
  | { does: 'decline'; answer?: string }
  | { does: 'archive' }
  | { does: 'answer'; answer: string; button?: string }
  | { does: 'passOn'; words: string }
  | { does: 'later'; until: number };

/** A reply the user has given and still has to confirm. */
export interface Plan {
  /** Null while something has to be cleared up first. */
  reply: Reply | null;
  /** What it will do, or what has to be cleared up. */
  says: string;
}

export type AgentCardDetails = Pick<
  AgentDetail,
  'name' | 'instructions' | 'skills' | 'runs' | 'allowed' | 'asks' | 'denied'
>;

export interface HeldItem {
  proposedAgent?: AgentCardDetails & { icon: AgentIconValue };
  createdAgentId?: string;
  key: string;
  label: string;
  detail: string;
  /** Shown when opened. For a message, this is the exact text that will be sent. */
  body: string;
  /** What `body` takes the place of. */
  before?: string;
  subject?: string;
  /** The email it is about, to show as its sender made it. */
  email?: string;
  /** The email it answers. */
  answers?: string;
  source?: ReviewEmail;
  editable: boolean;
  status: 'pending' | 'done' | 'skipped' | 'failed';
  error?: string;
}

/**
 * One thing on the user's list. Most hold an action and exactly what it will
 * do. The rest, with the action "filed", tell or ask the user something.
 */
export interface HeldAction {
  id: string;
  agentId: string;
  connection: string;
  action: string;
  component:
    | 'message'
    | 'batch'
    | 'permission'
    | 'event'
    | 'edit'
    | 'update'
    | 'question'
    | 'choice'
    /** Several things to fill in. */
    | 'form'
    | 'problem'
    /** Something to do. It stays until the user has done it. */
    | 'reminder'
    | 'suggestion'
    /** A page an agent made. */
    | 'page';
  /** Nothing happens until the user answers. */
  needsYou: boolean;
  /** Needs no answer, but the user would regret missing it. */
  important?: boolean;
  topic: string;
  title: string;
  reason: string;
  verb: { one: string; many: string; past: string };
  items: HeldItem[];
  /** An update's facts. */
  rows?: { name: string; value: string }[];
  /** What a question or a choice lets the user pick. */
  options?: {
    name: string;
    detail?: string | undefined;
    value?: string | undefined;
  }[];
  form?: Form;
  link?: { label: string; url: string };
  pageId?: string;
  /** A second thing the user can do with it. */
  other?: string;
  /** What the agent does when `other` is pressed. */
  does?: string;
  /** The emails it is about. The user can read and archive them right there. */
  emails?: ReviewEmail[];
  /** What the user picked. */
  answer?: string;
  /** Which button they used to act on their choice. */
  answerButton?: string;
  /** What the agent said once it had acted on the answer. */
  result?: string;
  event?: {
    title: string;
    from: string;
    to: string;
    nearby: { title: string; start: string }[];
  };
  status: HeldStatus;
  createdAt: number;
  expiresAt: number;
  decidedAt: number | null;
  /** Put off by the user until then. */
  later?: number;
  /** Why it was taken off the list, and whether the user has seen that. */
  cleared?: { why: string; seen: boolean };
  plan?: Plan;
  /** The last thing in Main's chat and in the agent's own when it came. */
  after?: Record<string, string>;
  /** Asked once after a yes: whether it needs asking next time. */
  next?: { title: string; options: { choice: NextChoice; label: string }[] };
}

/** Who a "don't ask again" covers. The app checks it, not the agent. */
export type NextChoice = 'people' | 'known' | 'always';

export interface PermissionPage {
  connections: {
    id: string;
    name: string;
    note: string;
    on: boolean;
    /** Off hides the whole connection from the agent. */
    canSwitch: boolean;
    groups: {
      name: string;
      actions: {
        id: string;
        name: string;
        about?: string | undefined;
        access: Access;
      }[];
    }[];
  }[];
  rules: { text: string }[];
}

export interface Email {
  subject: string;
  text: string;
  html: string | null;
}

export interface ReviewEmail {
  id: string;
  from: string;
  subject: string;
  /** When it was sent, as an ISO time. Empty when the email doesn’t say. */
  date: string;
  /** The Message-ID header, which stays the same when an email is archived. */
  messageId?: string;
  preview?: string;
}

export interface ReviewList {
  id: string;
  summary: string;
  /** Topics in the order Main chose, those that need the user first. */
  topics: string[];
  /** Good to know, but Main found them worth putting first. */
  raised: string[];
  createdAt: number;
}

/** The user was away long enough for the list to go quiet. */
export interface Back {
  days: number;
  /** Days the Mac was on for a while. */
  awake: number;
  /** Agents that stopped because nobody was reading them. */
  paused: string[];
}

export interface MissedNight {
  night: string;
  /** Why nothing ran, in the user's words. */
  reason: string;
  tasks: {
    agentId: string;
    title: string;
    detail: string;
    /** It is for something that happens today. */
    soon: boolean;
  }[];
  answer: 'open' | 'run' | 'wait';
}

export interface ModelChoice {
  id: string;
  label: string;
  /** What it's good at, or how fast it is here. */
  note: string;
  /** Bytes on disk, or to download. */
  size: number | null;
  /** Can be used now, has to be downloaded first, or won't fit in memory. */
  ready: 'yes' | 'download' | 'too big';
  /** The one to suggest first. */
  best?: boolean | undefined;
  /** Shown before the full list is opened. */
  featured?: boolean;
  efforts?: ModelEffort[];
}

/** Every model in one place, such as Ollama or ChatGPT. */
export interface ModelGroup {
  provider: ModelPlace;
  name: string;
  note: string;
  /** What agents read leaves this Mac. */
  cloud: boolean;
  /** Cloud accounts start signed out. Things on this Mac need no sign-in. */
  signedIn: boolean;
  /** A stopped server that Nightwatch can start to discover its models. */
  canStart?: boolean;
  models: ModelChoice[];
}

export interface LocalHardware {
  chip: string | null;
  memoryBytes: number;
  unifiedMemory: boolean;
  /** Estimated peak memory bandwidth in decimal GB/s. */
  bandwidth: { low: number; high: number } | null;
}

export interface ModelList {
  /** This Mac's memory, in GB. */
  memory: number;
  hardware?: LocalHardware;
  groups: ModelGroup[];
}

export interface Download {
  id: string;
  label: string;
  done: number;
  total: number;
  /** Why it stopped. It carries on from the same place. */
  problem: string | null;
}

export interface Problem {
  id: string;
  title: string;
  detail: string;
}

export type Account = 'gmail' | 'calendar';

export interface AppState {
  setup: {
    stage: SetupStage;
    /** What the user picked, or typed. */
    job: { id: string; text: string } | null;
    /** What they picked before it, then changed their mind about. */
    earlier: { id: string; text: string }[];
    /** The agent setup made for it. */
    agentId: string | null;
    /** The answer to the job's question. */
    details: string;
    /** Whether the user ran it right away or left it for tonight. */
    choice: 'run' | 'wait' | null;
    /** `said` is the agent's own last words. */
    firstRun: { emails: number; error: string | null; said: string } | null;
  };
  model: (ModelRef & { label: string }) | null;
  download: Download | null;
  /** ChatGPT's sign-in is open in the user's browser. */
  signingIn: boolean;
  gmail: { address: string } | null;
  calendar: { address: string } | null;
  /** Which sign-in is open in the user's browser. */
  connecting: Account | 'server' | null;
  /** MCP servers the user added. */
  servers: { id: string; name: string; address: string }[];
  /** Built-in MCP servers not added yet. `address` is what adds one. */
  offers: { name: string; note: string; address: string }[];
  agents: AgentSummary[];
  /** Newest first. */
  archived: ArchivedAgent[];
  runs: RunProgress[];
  held: HeldAction[];
  list: ReviewList | null;
  back: Back | null;
  missed: MissedNight | null;
  lastNight: { tokens: number; ran: boolean } | null;
  problems: Problem[];
  exaKeySaved: boolean;
  settings: {
    nav: NavMode;
    idleMinutes: number;
    onlyWhenPluggedIn: boolean;
    keepAwake: boolean;
    startAtLogin: boolean;
    autoStartModelServer: boolean;
    searchProvider: SearchProvider;
    cloudSearchProvider: CloudSearchProvider;
    quietAfterDays: number;
    ideasEveryDays: number;
  };
  /** The latest changes to how Nightwatch works, newest first. */
  changes: Change[];
}

export interface Change {
  id: number;
  at: number;
  /** An agent's id, "user", or "outside" for another program. */
  by: string;
  title: string;
  was: string;
  now: string;
  undone: boolean;
}

export interface WorkStep {
  id: string;
  title: string;
  note: string;
  detail: string;
  failed: boolean;
}

export interface ChatCauseDetails {
  causeAgent?: string;
  causeDetails?: string;
}

export interface ChatLink {
  label: string;
  url: string;
}

export type ChatEntry = (
  | { kind: 'user'; id: string; text: string; at: number }
  | {
      kind: 'agent-message';
      id: string;
      direction: 'incoming' | 'outgoing';
      title: string;
      agentName: string;
      text: string;
      causeAgent?: string;
      at: number;
    }
  | {
      kind: 'agent';
      id: string;
      text: string;
      at: number;
      streaming: boolean;
    }
  | ({
      kind: 'work';
      id: string;
      /** Why this work started, when it was not the user's message. */
      cause: string | null;
      steps: WorkStep[];
      tokens: number;
      startedAt: number;
      endedAt: number | null;
    } & ChatCauseDetails)
  /** Why the agent spoke, when the user hadn't. */
  | ({ kind: 'note'; id: string; text: string; at: number } & ChatCauseDetails)
  | { kind: 'list'; id: string; listId: string; at: number }
  | { kind: 'page'; id: string; pageId: string; at: number }
  /** Every link in what the agent said and showed in one turn, at its end. */
  | { kind: 'links'; id: string; links: ChatLink[]; at: number }
  /** What the agent changed about Nightwatch. */
  | { kind: 'receipt'; id: string; changes: number[]; at: number }
  | { kind: 'error'; id: string; text: string; at: number }
) & {
  /** The run it belongs to, if nobody asked for it in the chat. */
  run?: string;
};

/** Where someone or something else starts to speak. */
export const startsTurn = (entry: ChatEntry) =>
  entry.kind === 'user' ||
  entry.kind === 'note' ||
  (entry.kind === 'agent-message' && entry.direction === 'incoming') ||
  entry.kind === 'list' ||
  (entry.kind === 'work' && entry.cause !== null);

/** Updates that came while the user was away, shown as one. */
export interface Digest {
  id: string;
  read: boolean;
  updates: { run: string; title: string; at: number }[];
  /** Null when there is none, or when an update came after it. */
  summary: string | null;
  summarizing: boolean;
}

export interface Conversation {
  agentId: string;
  /** What the agent was told to do when it first worked. Main has none. */
  instructions?: string;
  entries: ChatEntry[];
  /** Oldest first. */
  digests: Digest[];
  busy: boolean;
  /** What the agent expects to be asked next. */
  ideas: string[];
  /** The user's likely next message, for them to accept, change or ignore. */
  suggestion: string | null;
  /** Tokens used by the reply in progress. */
  tokens: number;
}

/** A message or report that has the words the user searched for. */
export interface FoundMessage {
  agentId: string;
  entryId: string;
  from: 'user' | 'agent' | 'other agent' | 'report';
  /** A report's title. */
  title?: string;
  at: number;
  /** The text around the match, cut to fit a line or two. */
  before: string;
  match: string;
  after: string;
}

export interface AgentDetail {
  id: string;
  name: string;
  instructions: string;
  memory: string;
  /** Names of the skills it can load. */
  skills: string[];
  /** Plain-word summary of the schedule. */
  runs: string;
  times: { id: string; when: string; task: string }[];
  whenBusy: 'wait' | 'run';
  paused: boolean;
  /** A temporary agent's last day. */
  until: string | null;
  allowed: string[];
  asks: string[];
  denied: string[];
  /** Tools and components it built. */
  built: {
    kind: MadeKind;
    name: string;
    title: string;
    about: string;
    code: string;
    uses: number;
    error: string | null;
    versions: { id: number; at: number; current: boolean }[];
  }[];
}

export interface TokenCount {
  /** Read by the model, without what it had kept from before. */
  input: number;
  /** Read again from the provider's cache. */
  cached: number;
  output: number;
}

export interface TokenHistory {
  /** Inclusive local calendar dates. */
  from: string;
  through: string;
  days: {
    day: string;
    quarters: (TokenCount & { quarter: number })[];
  }[];
}

export interface TokenUse {
  providers: (TokenCount & {
    id: string;
    name: string;
    models: (TokenCount & { name: string })[];
  })[];
  agents: (TokenCount & { id: string; name: string })[];
  history?: TokenHistory;
}

/** Every call the app can make. */
export interface Api {
  /** Writes a summary of updates that came while the user was away. */
  summarize(input: { agentId: string; digestId: string }): void;
  state(): AppState;
  /** Tokens used over the last days, today included, or ever since. */
  usage(input: { days: number | null; byDay?: boolean }): TokenUse;
  models(): ModelList;
  startModelServer(input: { provider: ModelPlace }): void;
  /** Downloads it first if it has to. Until then the current one stays. */
  chooseModel(input: ModelRef): void;
  cancelDownload(): void;
  /** Opens the browser. The state says when it's done. */
  signInToChatGpt(): void;
  cancelSignIn(): void;
  /** Checked with Google, then kept in the Keychain. */
  addGeminiKey(input: { key: string }): void;
  signOutOfModel(input: { provider: 'chatgpt' | 'gemini' }): void;
  /** A model by its Hugging Face name, such as "unsloth/Qwen3.5-9B-GGUF". */
  addModel(input: { repo: string }): void;
  setModelServer(input: { address: string | null }): void;
  /** One of the jobs on offer, or the user's own words. */
  chooseJob(input: { job: string } | { text: string }): void;
  /** Back to the jobs on offer. */
  pickAnother(): void;
  connect(input: { account: Account; address: string }): void;
  /** Gives up on the sign-in that is open. */
  cancelConnect(): void;
  /** Takes back the sign-in. Agents keep their settings for next time. */
  disconnect(input: { account: Account }): void;
  /** Answers once it's connected, or says the server wants a key. */
  addServer(input: { address: string; key?: string | undefined }): {
    needsKey: string | null;
  };
  removeServer(input: { id: string }): void;
  /** For each connection, the agents that have it switched on. */
  whoUses(): Record<string, string[]>;
  /**
   * `details` answers the job's question. `also` lists connections the agent
   * can use beyond those the job asks for.
   */
  createFirstAgent(input: {
    details: string;
    also?: string[] | undefined;
  }): void;
  /** Leaves the first run for tonight. */
  finishSetup(): void;
  resetSetup(): void;
  conversation(input: { agentId: string }): Conversation;
  /** Messages and reports in every chat with all these words, newest first. */
  searchConversations(input: { text: string }): FoundMessage[];
  /** `items` are the open items the user sees, in the order of their numbers. */
  send(input: {
    agentId: string;
    text: string;
    items?: string[] | undefined;
  }): void;
  /** Does what was planned for these. */
  doPlans(input: { heldIds: string[] }): void;
  dropPlans(input: { heldIds: string[] }): void;
  /** Puts an item off until tomorrow morning. */
  putOff(input: { heldId: string }): void;
  /** Puts back an item that was cleared or put off. */
  restoreItem(input: { heldId: string }): void;
  sawCleared(input: { heldIds: string[] }): void;
  stop(input: { agentId: string }): void;
  runAgent(input: { agentId: string }): void;
  agent(input: { agentId: string }): AgentDetail;
  setInstructions(input: { agentId: string; text: string }): void;
  setMemory(input: { agentId: string; text: string }): void;
  skills(): SkillList;
  skill(input: { name: string }): SkillDetail;
  createSkill(input: {
    name: string;
    description: string;
    instructions: string;
  }): { name: string };
  /** One that isn't the user's own is copied first, and the copy is used. */
  changeSkill(input: {
    name: string;
    description: string;
    instructions: string;
  }): void;
  deleteSkill(input: { name: string }): void;
  /** Gives an agent a skill, or takes it away. */
  switchSkill(input: { agentId: string; skill: string; on: boolean }): void;
  /** Finds skills in this folder too. Nothing in it is ever changed. */
  addSkillFolder(input: { path: string }): void;
  removeSkillFolder(input: { path: string }): void;
  /** The user's own request, so it needs no approval. */
  createAgent(input: { job: string }): { agentId: string };
  /** Stops it and puts it away, with its chat, memory and settings. */
  archiveAgent(input: { agentId: string }): void;
  restoreAgent(input: { agentId: string }): void;
  /** Deletes an archived agent for good. */
  deleteAgent(input: { agentId: string }): void;
  addTime(input: { agentId: string; time: NewTime }): void;
  removeTime(input: { agentId: string; timeId: string }): void;
  updateAgent(input: {
    agentId: string;
    name?: string | undefined;
    whenBusy?: 'wait' | 'run' | undefined;
    paused?: boolean | undefined;
    until?: string | null | undefined;
  }): void;
  /** One email in the user's inbox. */
  email(input: { id: string }): Email;
  permissions(input: { agentId: string }): PermissionPage;
  setAccess(input: {
    agentId: string;
    connection: string;
    actions: string[];
    access: Access;
  }): void;
  switchConnection(input: {
    agentId: string;
    connection: string;
    on: boolean;
  }): void;
  forgetRule(input: { agentId: string; index: number }): void;
  answerNext(input: { heldId: string; choice: NextChoice | 'ask' }): void;
  approve(input: {
    heldId: string;
    include: string[];
    edits: Record<string, string>;
  }): void;
  /** `answer` is the item's other button, such as "Another time". */
  decline(input: { heldId: string; answer?: string | undefined }): void;
  answer(input: {
    heldId: string;
    answer: string;
    button?: string | undefined;
  }): void;
  answerForm(input: { heldId: string; values: FormValues }): void;
  /** Archives the emails an item is about, which settles it. */
  archive(input: { heldId: string }): void;
  /** The user is at the app. Without this, the list goes quiet. */
  seen(): void;
  /** The user has an agent's chat open. */
  read(input: { agentId: string }): void;
  /** `only` runs one agent's work, and leaves the rest for tonight. */
  answerMissedNight(input: {
    answer: 'run' | 'wait';
    only?: string | undefined;
  }): void;
  updateSettings(input: Partial<AppState['settings']>): void;
  setExaKey(input: { key: string | null }): void;
  undo(input: { changeId: number }): void;
  /** `look` shows it with an earlier version of the agent's own part. */
  page(input: { pageId: string; look?: number | undefined }): PageView;
  /** Goes back to an earlier look, for this page and the ones to come. */
  useLook(input: { pageId: string; look: number }): void;
  pressPage(input: { pageId: string; button: string }): void;
  /** Drawing a page failed. The agent sees why. */
  pageFailed(input: { pageId: string; component: string; error: string }): void;
  restoreBuilt(input: { agentId: string; versionId: number }): void;
  removeBuilt(input: { agentId: string; kind: MadeKind; name: string }): void;
}

export type ApiMethod = keyof Api;
export type ApiInput<M extends ApiMethod> =
  Parameters<Api[M]> extends [infer I] ? I : undefined;
export type ApiOutput<M extends ApiMethod> = ReturnType<Api[M]>;

export type DaemonEvent =
  | { type: 'state'; state: AppState }
  | { type: 'conversation'; conversation: Conversation };
