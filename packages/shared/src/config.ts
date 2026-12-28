import * as v from 'valibot';

/** What an agent may do with one action. */
export const AccessSchema = v.picklist(['allow', 'ask', 'deny']);
export type Access = v.InferOutput<typeof AccessSchema>;

/** settings.json */
export const SettingsSchema = v.object({
  /** Null until the user has chosen one during setup. */
  model: v.optional(
    v.nullable(v.object({ provider: v.literal('ollama'), id: v.string() })),
    null,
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
  connections: v.optional(
    v.object({
      gmail: v.optional(
        v.nullable(
          v.object({
            address: v.string(),
            account: v.string(),
            configPath: v.string(),
          }),
        ),
        null,
      ),
    }),
    {},
  ),
});
export type Settings = v.InferOutput<typeof SettingsSchema>;

/** agents/<id>/agent.json */
export const AgentFileSchema = v.object({
  name: v.pipe(v.string(), v.minLength(1), v.maxLength(40)),
  icon: v.optional(v.string(), 'star'),
});
export type AgentFile = v.InferOutput<typeof AgentFileSchema>;

/** agents/<id>/permissions.json: connections, each off or with per-action access. */
export const PermissionsSchema = v.record(
  v.string(),
  v.object({
    on: v.boolean(),
    actions: v.record(v.string(), AccessSchema),
  }),
);
export type Permissions = v.InferOutput<typeof PermissionsSchema>;

const timeOfDay = v.pipe(
  v.string(),
  v.regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM.'),
);

/** agents/<id>/schedule.json */
export const ScheduleSchema = v.object({
  runs: v.array(
    v.object({
      id: v.string(),
      kind: v.literal('nightly'),
      from: v.optional(timeOfDay, '22:00'),
      before: timeOfDay,
      task: v.string(),
    }),
  ),
});
export type Schedule = v.InferOutput<typeof ScheduleSchema>;
