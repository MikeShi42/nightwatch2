import type { Access, NewTime } from './config.ts';

/** What the daemon tells the app. The app draws this and keeps no truth of its own. */

export type SetupStage =
  | 'model'
  | 'job'
  | 'connect'
  | 'agent'
  | 'running'
  /** The first run is over and its results are on screen. */
  | 'check'
  | 'done';

export interface AgentSummary {
  id: string;
  name: string;
  icon: string;
  running: boolean;
  temporary: boolean;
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
  | 'expired'
  | 'failed'
  /** The app stopped while this was being carried out, so it may have happened. */
  | 'uncertain';

export interface HeldItem {
  key: string;
  label: string;
  detail: string;
  /** Shown when opened. For a message, this is the exact text that will be sent. */
  body: string;
  subject?: string;
  /** The email it is about, to show as its sender made it. */
  email?: string;
  editable: boolean;
  status: 'pending' | 'done' | 'skipped' | 'failed';
  error?: string;
}

/** An action the user has to approve, holding exactly what will happen. */
export interface HeldAction {
  id: string;
  agentId: string;
  connection: string;
  action: string;
  component: 'message' | 'batch' | 'permission';
  topic: string;
  title: string;
  reason: string;
  verb: { one: string; many: string; past: string };
  items: HeldItem[];
  status: HeldStatus;
  createdAt: number;
  expiresAt: number;
  decidedAt: number | null;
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
      actions: { id: string; name: string; access: Access }[];
    }[];
  }[];
  rules: { text: string }[];
}

export interface Email {
  subject: string;
  text: string;
  html: string | null;
}

export interface ReviewList {
  id: string;
  summary: string;
  /** Held action topics, in the order Main chose. */
  topics: string[];
  createdAt: number;
}

export interface MissedNight {
  night: string;
  /** Why nothing ran, in the user's words. */
  reason: string;
  tasks: { agentId: string; title: string; detail: string }[];
  answer: 'open' | 'run' | 'wait';
}

export interface LocalModel {
  provider: 'ollama';
  id: string;
  label: string;
  /** Bytes on disk. */
  size: number;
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
    firstRun: { emails: number; error: string | null } | null;
  };
  model: { id: string; label: string } | null;
  gmail: { address: string } | null;
  calendar: { address: string } | null;
  /** Which sign-in is open in the user's browser. */
  connecting: Account | null;
  agents: AgentSummary[];
  runs: RunProgress[];
  held: HeldAction[];
  list: ReviewList | null;
  missed: MissedNight | null;
  lastNight: { tokens: number; ran: boolean } | null;
  problems: Problem[];
  settings: {
    idleMinutes: number;
    onlyWhenPluggedIn: boolean;
    keepAwake: boolean;
    startAtLogin: boolean;
  };
}

export interface WorkStep {
  id: string;
  title: string;
  note: string;
  detail: string;
  failed: boolean;
}

export type ChatEntry =
  | { kind: 'user'; id: string; text: string; at: number }
  | {
      kind: 'agent';
      id: string;
      text: string;
      at: number;
      streaming: boolean;
    }
  | {
      kind: 'work';
      id: string;
      /** Why this work started, when it was not the user's message. */
      cause: string | null;
      steps: WorkStep[];
      tokens: number;
      startedAt: number;
      endedAt: number | null;
    }
  /** Why the agent spoke, when the user hadn't. */
  | { kind: 'note'; id: string; text: string }
  | { kind: 'list'; id: string; listId: string; at: number }
  | { kind: 'error'; id: string; text: string; at: number };

export interface Conversation {
  agentId: string;
  entries: ChatEntry[];
  busy: boolean;
  /** Tokens used by the reply in progress. */
  tokens: number;
}

export interface AgentDetail {
  id: string;
  name: string;
  instructions: string;
  memory: string;
  /** Plain-word summary of the schedule. */
  runs: string;
  times: { id: string; when: string; task: string }[];
  whenBusy: 'wait' | 'run';
  /** A temporary agent's last day. */
  until: string | null;
  allowed: string[];
  asks: string[];
  denied: string[];
}

/** Every call the app can make. */
export interface Api {
  state(): AppState;
  models(): LocalModel[];
  chooseModel(input: { id: string }): void;
  chooseJob(input: { job: 'inbox' }): void;
  connect(input: { account: Account; address: string }): void;
  createFirstAgent(): void;
  finishSetup(input: { outcome: 'nightly' | 'wait' }): void;
  resetSetup(): void;
  conversation(input: { agentId: string }): Conversation;
  send(input: { agentId: string; text: string }): void;
  stop(input: { agentId: string }): void;
  runAgent(input: { agentId: string }): void;
  agent(input: { agentId: string }): AgentDetail;
  setInstructions(input: { agentId: string; text: string }): void;
  setMemory(input: { agentId: string; text: string }): void;
  /** The user's own request, so it needs no approval. */
  createAgent(input: { job: string }): { agentId: string };
  removeAgent(input: { agentId: string }): void;
  addTime(input: { agentId: string; time: NewTime }): void;
  removeTime(input: { agentId: string; timeId: string }): void;
  updateAgent(input: {
    agentId: string;
    whenBusy?: 'wait' | 'run' | undefined;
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
  decline(input: { heldId: string }): void;
  answerMissedNight(input: { answer: 'run' | 'wait' }): void;
  updateSchedulingSettings(input: Partial<AppState['settings']>): void;
}

export type ApiMethod = keyof Api;
export type ApiInput<M extends ApiMethod> =
  Parameters<Api[M]> extends [infer I] ? I : undefined;
export type ApiOutput<M extends ApiMethod> = ReturnType<Api[M]>;

export type DaemonEvent =
  | { type: 'state'; state: AppState }
  | { type: 'conversation'; conversation: Conversation };
