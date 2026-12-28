import * as v from 'valibot';
import type { ApiInput, ApiMethod } from './protocol.ts';

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(200));
const agent = v.object({ agentId: id });
const none = v.undefined();

/** What each call accepts. The daemon checks it before doing anything. */
export const AppMethods = {
  state: none,
  models: none,
  chooseModel: v.object({ id }),
  chooseJob: v.object({ job: v.literal('inbox') }),
  connectGmail: v.object({ address: v.pipe(v.string(), v.maxLength(254)) }),
  createFirstAgent: none,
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
  approve: v.object({
    heldId: id,
    include: v.array(v.string()),
    edits: v.record(v.string(), v.pipe(v.string(), v.maxLength(100_000))),
  }),
  decline: v.object({ heldId: id }),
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
