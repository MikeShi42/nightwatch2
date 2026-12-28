import * as v from 'valibot';
import { AccessSchema, ModelRefSchema, NewTimeSchema } from './config.ts';
import { jobs } from './jobs.ts';
import type { ApiInput, ApiMethod } from './protocol.ts';

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(200));
const agent = v.object({ agentId: id });
const none = v.undefined();
const words = v.pipe(v.string(), v.maxLength(200));

/** What each call accepts. The daemon checks it before doing anything. */
export const AppMethods = {
  state: none,
  models: none,
  chooseModel: ModelRefSchema,
  cancelDownload: none,
  signInToChatGpt: none,
  cancelSignIn: none,
  addGeminiKey: v.object({
    key: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(400)),
  }),
  signOutOfModel: v.object({ provider: v.picklist(['chatgpt', 'gemini']) }),
  addModel: v.object({ repo: words }),
  setModelServer: v.object({ address: v.nullable(words) }),
  chooseJob: v.union([
    v.object({ job: v.picklist(jobs.map(job => job.id)) }),
    v.object({
      text: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(2000)),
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
    details: v.pipe(v.string(), v.maxLength(4000)),
  }),
  finishSetup: v.object({ outcome: v.picklist(['nightly', 'wait']) }),
  resetSetup: none,
  conversation: agent,
  send: v.object({
    agentId: id,
    text: v.pipe(v.string(), v.maxLength(100_000)),
  }),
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
  createAgent: v.object({
    job: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(2000)),
  }),
  removeAgent: agent,
  addTime: v.object({ agentId: id, time: NewTimeSchema }),
  removeTime: v.object({ agentId: id, timeId: id }),
  updateAgent: v.object({
    agentId: id,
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
  seen: none,
  answerMissedNight: v.object({ answer: v.picklist(['run', 'wait']) }),
  updateSchedulingSettings: v.partial(
    v.object({
      idleMinutes: v.pipe(v.number(), v.minValue(0), v.maxValue(240)),
      onlyWhenPluggedIn: v.boolean(),
      keepAwake: v.boolean(),
      startAtLogin: v.boolean(),
    }),
  ),
} satisfies { [M in ApiMethod]: v.GenericSchema<unknown, ApiInput<M>> };
