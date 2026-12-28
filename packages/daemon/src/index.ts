export { systemClock, type Clock } from './clock.ts';
export {
  createDaemon,
  type Daemon,
  type DaemonApi,
  type DaemonOptions,
  type GoogleAccount,
} from './daemon.ts';
export type {
  MailAddress,
  MailClient,
  MailMessage,
  MailSummary,
} from './mail.ts';
export { modelLabel, ollama, type ModelSource } from './models.ts';
export {
  macSystem,
  parseSleepLog,
  type SleepSpan,
  type System,
} from './system.ts';
export type * from './calendar.ts';
export { calendula } from './calendula.ts';
export { himalaya } from './himalaya.ts';
export { folders, sockets } from './paths.ts';
export { realParts, serve } from './serve.ts';
