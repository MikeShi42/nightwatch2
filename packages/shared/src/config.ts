import * as v from 'valibot';

/**
 * Far more than anyone would write. These stop runaway text from filling the
 * disk or the screen, and are never how long something should be. Say that in
 * the description an agent reads.
 */
export const MOST_TEXT = 10_000;
export const MOST_NAME = 200;

/** What an agent may do with one action. */
export const AccessSchema = v.picklist(['allow', 'ask', 'deny']);
export type Access = v.InferOutput<typeof AccessSchema>;

const googleAccount = v.object({
  address: v.string(),
  account: v.string(),
  configPath: v.string(),
});

/** An MCP server the user added. Its key or sign-in is in the Keychain. */
export const OwnServerSchema = v.object({
  id: v.pipe(v.string(), v.regex(/^mcp-[a-z0-9-]{1,40}$/)),
  name: v.pipe(v.string(), v.minLength(1), v.maxLength(MOST_NAME)),
  url: v.pipe(v.string(), v.url()),
});
export type OwnServer = v.InferOutput<typeof OwnServerSchema>;

/** Where a model runs. The last two are in the cloud. */
export const ModelPlaceSchema = v.picklist([
  'nightwatch',
  'ollama',
  'omlx',
  'splash',
  'lmstudio',
  'server',
  'chatgpt',
  'gemini',
]);
export type ModelPlace = v.InferOutput<typeof ModelPlaceSchema>;

export const ModelEffortSchema = v.picklist([
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);
export type ModelEffort = v.InferOutput<typeof ModelEffortSchema>;

export const ModelRefSchema = v.object({
  provider: ModelPlaceSchema,
  effort: v.optional(ModelEffortSchema),
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(300)),
});
export type ModelRef = v.InferOutput<typeof ModelRefSchema>;

/** A model file on Hugging Face, pinned so it can be checked. */
export const ModelFileSchema = v.object({
  id: v.string(),
  label: v.string(),
  repo: v.pipe(v.string(), v.regex(/^[\w.-]+\/[\w.-]+$/)),
  revision: v.pipe(v.string(), v.regex(/^[0-9a-f]{40}$/)),
  file: v.pipe(v.string(), v.regex(/^[\w.-]+\.gguf$/)),
  size: v.pipe(v.number(), v.integer(), v.minValue(1)),
  sha256: v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/)),
});
export type ModelFile = v.InferOutput<typeof ModelFileSchema>;

export const NavModeSchema = v.picklist(['list', 'constellations']);
export type NavMode = v.InferOutput<typeof NavModeSchema>;

export const SearchProviderSchema = v.picklist([
  'duckduckgo',
  'parallel',
  'exa',
]);
export type SearchProvider = v.InferOutput<typeof SearchProviderSchema>;
export const CloudSearchProviderSchema = v.union([
  v.literal('model'),
  SearchProviderSchema,
]);
export type CloudSearchProvider = v.InferOutput<
  typeof CloudSearchProviderSchema
>;
export const searchProviderNames: Record<SearchProvider, string> = {
  duckduckgo: 'DuckDuckGo',
  parallel: 'Parallel',
  exa: 'Exa',
};

/** settings.json */
export const SettingsSchema = v.object({
  /** Null until the user has chosen one during setup. */
  model: v.optional(v.nullable(ModelRefSchema), null),
  /** Models the user added by name, on top of the ones Nightwatch suggests. */
  models: v.optional(v.array(ModelFileSchema), []),
  /** Another server that speaks OpenAI's API, such as http://127.0.0.1:8080. */
  modelServer: v.optional(v.nullable(v.pipe(v.string(), v.url())), null),
  autoStartModelServer: v.optional(v.boolean(), true),
  /** Search for local models, or for a cloud model without built-in search. */
  searchProvider: v.optional(SearchProviderSchema, 'duckduckgo'),
  cloudSearchProvider: v.optional(CloudSearchProviderSchema, 'model'),
  /** Optional launch program for the matching custom server on this Mac. */
  modelServerStartup: v.optional(
    v.object({
      address: v.pipe(v.string(), v.url()),
      command: v.pipe(v.string(), v.startsWith('/')),
      args: v.optional(v.array(v.string()), []),
    }),
  ),
  schedule: v.optional(
    v.object({
      idleMinutes: v.optional(
        v.pipe(v.number(), v.minValue(0), v.maxValue(240)),
        10,
      ),
      onlyWhenPluggedIn: v.optional(v.boolean(), true),
      keepAwake: v.optional(v.boolean(), true),
      startAtLogin: v.optional(v.boolean(), true),
    }),
    {},
  ),
  appearance: v.optional(
    v.object({ nav: v.optional(NavModeSchema, 'list') }),
    {},
  ),
  list: v.optional(
    v.object({
      /** Days without the user until the list stops being updated. */
      quietAfterDays: v.optional(
        v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(14)),
        2,
      ),
      /** Days between ideas for new agents. 0 is none. */
      ideasEveryDays: v.optional(
        v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(60)),
        7,
      ),
    }),
    {},
  ),
  /** More folders to find skills in, such as ~/.claude/skills. */
  skillFolders: v.optional(
    v.array(v.pipe(v.string(), v.regex(/^~?\//, 'Use a full path.'))),
    [],
  ),
  connections: v.optional(
    v.object({
      gmail: v.optional(v.nullable(googleAccount), null),
      calendar: v.optional(v.nullable(googleAccount), null),
      servers: v.optional(v.array(OwnServerSchema), []),
    }),
    {},
  ),
});
export type Settings = v.InferOutput<typeof SettingsSchema>;

const timeOfDay = v.pipe(
  v.string(),
  v.regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM.'),
);
const day = v.pipe(v.string(), v.isoDate('Use YYYY-MM-DD.'));

const cell = (max: number) =>
  v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(max));

export const ConstellationSchema = v.pipe(
  v.object({
    stars: v.pipe(
      v.array(v.strictTuple([cell(10), cell(8)])),
      v.minLength(5),
      v.maxLength(7),
    ),
    lines: v.array(v.strictTuple([cell(6), cell(6)])),
  }),
  v.check(
    ({ stars, lines }) =>
      new Set(stars.map(([x, y]) => x + y * 11)).size === stars.length &&
      lines.every(([a, b]) => a !== b && a < stars.length && b < stars.length),
  ),
);
export type Constellation = v.InferOutput<typeof ConstellationSchema>;

const AgentIconSchema = v.fallback(
  v.union([v.string(), ConstellationSchema]),
  'inbox',
);
export type AgentIconValue = v.InferOutput<typeof AgentIconSchema>;

/** agents/<id>/agent.json */
export const AgentFileSchema = v.object({
  name: v.pipe(v.string(), v.minLength(1), v.maxLength(MOST_NAME)),
  icon: v.optional(AgentIconSchema, 'inbox'),
  /** A temporary agent's last day, such as 2027-01-15. Null has no last day. */
  until: v.optional(v.nullable(day), null),
  /** The skills it can load, by name. */
  skills: v.optional(v.array(v.string()), []),
  /** When it was archived. Only there while it is. */
  archivedAt: v.optional(v.number()),
});
export type AgentFile = v.InferOutput<typeof AgentFileSchema>;

/** agents/<id>/permissions.json: connections, each off or with per-action access. */
export const PermissionsSchema = v.record(
  v.string(),
  v.object({
    on: v.boolean(),
    actions: v.record(v.string(), AccessSchema),
    /** What needs no question, although the action is set to ask. */
    rules: v.optional(
      v.array(
        v.object({
          action: v.string(),
          /** These addresses, or anyone the user has emailed before. */
          who: v.union([v.array(v.string()), v.literal('known')]),
        }),
      ),
    ),
  }),
);
export type Permissions = v.InferOutput<typeof PermissionsSchema>;

/** agents/<id>/schedule.json */
const work = {
  id: v.string(),
  /** What to do, in a few words. */
  task: v.pipe(v.string(), v.minLength(1)),
  /** How to do it, when that takes more than the agent's instructions. */
  steps: v.optional(v.string()),
};
const exactly = {
  /** Exact times start even while the Mac is busy or on battery. */
  exact: v.optional(v.boolean(), false),
  /** Set by Nightwatch, so a time that passed before it was added is skipped. */
  addedAt: v.optional(v.number(), 0),
};
const nightly = v.object({
  ...work,
  kind: v.literal('nightly'),
  from: v.optional(timeOfDay, '22:00'),
  before: timeOfDay,
});
const daily = v.object({
  ...work,
  ...exactly,
  kind: v.literal('daily'),
  time: timeOfDay,
  /** 0 is Sunday. Left out, it means every day. */
  days: v.optional(
    v.pipe(
      v.array(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(6))),
      v.minLength(1),
    ),
  ),
});
const once = v.object({
  ...work,
  ...exactly,
  kind: v.literal('once'),
  date: day,
  time: timeOfDay,
});
export const TimeSchema = v.variant('kind', [nightly, daily, once]);
export type Time = v.InferOutput<typeof TimeSchema>;
/** A time before Nightwatch has given it an id. */
export const NewTimeSchema = v.variant('kind', [
  v.omit(nightly, ['id']),
  v.omit(daily, ['id', 'addedAt']),
  v.omit(once, ['id', 'addedAt']),
]);
export type NewTime = v.InferInput<typeof NewTimeSchema>;

export const ScheduleSchema = v.object({
  runs: v.array(TimeSchema),
  /** What to do when the Mac is in use at a time that isn't exact. */
  whenBusy: v.optional(v.picklist(['wait', 'run']), 'wait'),
  /** A paused agent runs only when asked. */
  paused: v.optional(v.boolean(), false),
});
export type Schedule = v.InferOutput<typeof ScheduleSchema>;
