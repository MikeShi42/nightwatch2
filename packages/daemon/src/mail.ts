import type { Unsubscribe, UnsubscribeCheck } from './unsubscribe.ts';

export interface MailAddress {
  name: string;
  email: string;
}

export interface MailSummary {
  id: string;
  from: MailAddress;
  subject: string;
  /** ISO time. */
  date: string;
}

export interface MailMessage extends MailSummary {
  messageId?: string;
  text: string;
  /** As the sender made it. Never show it outside a sandbox. */
  html: string | null;
  /** Where a reply would really go. */
  replyTo: MailAddress;
  /** The outcome of checking for an unsubscribe method, if requested. */
  unsubscribe: UnsubscribeCheck | null;
}

/** What agents' tools need from a mailbox. Ids are for the inbox. */
export interface MailClient {
  list(filter: { since?: number; query?: string }): Promise<MailSummary[]>;
  read(
    id: string,
    options?: { verifyUnsubscribe?: boolean },
  ): Promise<MailMessage>;
  draftReply(input: { id: string; to: string; body: string }): Promise<void>;
  archive(id: string): Promise<void>;
  reply(input: { id: string; to: string; body: string }): Promise<void>;
  send(input: { to: string[]; subject: string; body: string }): Promise<void>;
  unsubscribe(way: Unsubscribe): Promise<void>;
  /** Worked out from sent mail. */
  hasEmailed(address: string): Promise<boolean>;
}
