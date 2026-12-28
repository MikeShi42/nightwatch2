export { systemClock, type Clock } from './clock.ts';
export {
  createDaemon,
  type Daemon,
  type DaemonApi,
  type DaemonOptions,
  type GmailAccount,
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
export { himalaya } from './himalaya.ts';
export { folders, sockets } from './paths.ts';
export { realParts, serve } from './serve.ts';
