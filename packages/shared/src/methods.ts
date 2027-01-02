import * as v from 'valibot';
import {
  MOST_NAME,
  MOST_TEXT,
  AccessSchema,
  CloudSearchProviderSchema,
  ModelRefSchema,
  NavModeSchema,
  NewTimeSchema,
  SearchProviderSchema,
} from './config.ts';
import { jobs } from './jobs.ts';
import type { ApiInput, ApiMethod } from './protocol.ts';

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(200));
const agent = v.object({ agentId: id });
const items = v.object({
  heldIds: v.pipe(v.array(id), v.minLength(1), v.maxLength(1000)),
});
const none = v.undefined();
const words = v.pipe(v.string(), v.maxLength(MOST_TEXT));
const skill = v.object({
  name: id,
  description: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(1024)),
  instructions: v.pipe(
    v.string(),
    v.trim(),
    v.minLength(1),
    v.maxLength(100_000),
  ),
});
const folder = v.object({
  path: v.pipe(v.string(), v.minLength(1), v.maxLength(4000)),
});
const whole = v.pipe(v.number(), v.integer(), v.minValue(0));
const days = (low: number, high: number) =>
  v.pipe(v.number(), v.integer(), v.minValue(low), v.maxValue(high));

/** What each call accepts. The daemon checks it before doing anything. */
export const AppMethods = {
  state: none,
  usage: v.object({
    days: v.nullable(days(1, 3650)),
    byDay: v.optional(v.boolean()),
  }),
  models: none,
  startModelServer: v.object({ provider: ModelRefSchema.entries.provider }),
  chooseModel: ModelRefSchema,
  cancelDownload: none,
  signInToChatGpt: none,
  cancelSignIn: none,
  addGeminiKey: v.object({
    key: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(400)),
  }),
  setExaKey: v.object({
    key: v.nullable(
      v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(400)),
    ),
  }),
  signOutOfModel: v.object({ provider: v.picklist(['chatgpt', 'gemini']) }),
  addModel: v.object({ repo: words }),
  setModelServer: v.object({ address: v.nullable(words) }),
  chooseJob: v.union([
    v.object({ job: v.picklist(jobs.map(job => job.id)) }),
    v.object({
      text: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100_000)),
    }),
  ]),
  pickAnother: none,
  connect: v.object({
    account: v.picklist(['gmail', 'calendar']),
    address: v.pipe(v.string(), v.maxLength(254)),
  }),
  cancelConnect: none,
  disconnect: v.object({ account: v.picklist(['gmail', 'calendar']) }),
  addServer: v.object({
    address: v.pipe(v.string(), v.maxLength(2000)),
    key: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(4000))),
  }),
  removeServer: v.object({ id }),
  whoUses: none,
  createFirstAgent: v.object({
    details: v.pipe(v.string(), v.maxLength(100_000)),
    also: v.optional(v.pipe(v.array(id), v.maxLength(50))),
  }),
  finishSetup: none,
  resetSetup: none,
  conversation: agent,
  searchConversations: v.object({ text: words }),
  summarize: v.object({ agentId: id, digestId: id }),
  send: v.object({
    agentId: id,
    text: v.pipe(v.string(), v.maxLength(100_000)),
    items: v.optional(v.pipe(v.array(id), v.maxLength(1000))),
  }),
  doPlans: items,
  dropPlans: items,
  putOff: v.object({ heldId: id }),
  restoreItem: v.object({ heldId: id }),
  sawCleared: items,
  stop: agent,
  runAgent: agent,
  agent,
  setInstructions: v.object({
    agentId: id,
    text: v.pipe(v.string(), v.maxLength(100_000)),
  }),
  setMemory: v.object({
    agentId: id,
    text: v.pipe(v.string(), v.maxLength(100_000)),
  }),
  skills: none,
  skill: v.object({ name: id }),
  createSkill: skill,
  changeSkill: skill,
  deleteSkill: v.object({ name: id }),
  switchSkill: v.object({ agentId: id, skill: id, on: v.boolean() }),
  addSkillFolder: folder,
  removeSkillFolder: folder,
  createAgent: v.object({
    job: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100_000)),
  }),
  archiveAgent: agent,
  restoreAgent: agent,
  deleteAgent: agent,
  addTime: v.object({ agentId: id, time: NewTimeSchema }),
  removeTime: v.object({ agentId: id, timeId: id }),
  updateAgent: v.object({
    agentId: id,
    name: v.optional(
      v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MOST_NAME)),
    ),
    paused: v.optional(v.boolean()),
    whenBusy: v.optional(v.picklist(['wait', 'run'])),
    until: v.optional(v.nullable(v.pipe(v.string(), v.isoDate()))),
  }),
  email: v.object({ id }),
  permissions: agent,
  setAccess: v.object({
    agentId: id,
    connection: id,
    actions: v.pipe(v.array(id), v.minLength(1)),
    access: AccessSchema,
  }),
  switchConnection: v.object({
    agentId: id,
    connection: id,
    on: v.boolean(),
  }),
  forgetRule: v.object({
    agentId: id,
    index: v.pipe(v.number(), v.integer(), v.minValue(0)),
  }),
  answerNext: v.object({
    heldId: id,
    choice: v.picklist(['people', 'known', 'always', 'ask']),
  }),
  approve: v.object({
    heldId: id,
    include: v.array(v.string()),
    edits: v.record(v.string(), v.pipe(v.string(), v.maxLength(100_000))),
  }),
  decline: v.object({ heldId: id, answer: v.optional(words) }),
  answer: v.object({
    heldId: id,
    answer: words,
    button: v.optional(words),
  }),
  answerForm: v.object({
    heldId: id,
    values: v.record(
      v.string(),
      v.union([
        v.pipe(v.string(), v.maxLength(MOST_TEXT)),
        v.number(),
        v.boolean(),
        v.pipe(v.array(v.string()), v.maxLength(300)),
      ]),
    ),
  }),
  archive: v.object({ heldId: id }),
  seen: none,
  read: v.object({ agentId: v.string() }),
  answerMissedNight: v.object({
    answer: v.picklist(['run', 'wait']),
    only: v.optional(v.string()),
  }),
  updateSettings: v.partial(
    v.object({
      idleMinutes: v.pipe(v.number(), v.minValue(0), v.maxValue(240)),
      onlyWhenPluggedIn: v.boolean(),
      keepAwake: v.boolean(),
      startAtLogin: v.boolean(),
      autoStartModelServer: v.boolean(),
      searchProvider: SearchProviderSchema,
      cloudSearchProvider: CloudSearchProviderSchema,
      quietAfterDays: days(1, 14),
      ideasEveryDays: days(0, 60),
      nav: NavModeSchema,
    }),
  ),
  undo: v.object({ changeId: whole }),
  page: v.object({ pageId: id, look: v.optional(whole) }),
  useLook: v.object({ pageId: id, look: whole }),
  pressPage: v.object({ pageId: id, button: words }),
  pageFailed: v.object({
    pageId: id,
    component: id,
    error: v.pipe(v.string(), v.maxLength(2000)),
  }),
  restoreBuilt: v.object({ agentId: id, versionId: whole }),
  removeBuilt: v.object({
    agentId: id,
    kind: v.picklist(['tool', 'component']),
    name: id,
  }),
} satisfies { [M in ApiMethod]: v.GenericSchema<unknown, ApiInput<M>> };
