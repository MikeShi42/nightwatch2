import type {
  MailClient,
  MailFilter,
  MailMessage,
  MailSummary,
} from '@nightwatch/daemon';

type Unsubscribe = Parameters<MailClient['unsubscribe']>[0];

export interface FakeMessage {
  id: string;
  from: { name: string; email: string };
  subject: string;
  messageId?: string;
  text: string;
  html?: string;
  date: string;
  replyTo?: { name: string; email: string };
  unsubscribe?: Unsubscribe | null;
}

export const pageOf = (found: MailSummary[], page: number, size: number) => ({
  emails: found.slice((page - 1) * size, page * size),
  more: found.length > page * size,
});

/** A mailbox in memory. It records everything that would have left the Mac. */
export class FakeMailbox implements MailClient {
  inbox: FakeMessage[];
  archived: FakeMessage[] = [];
  unsubscribed: Unsubscribe[] = [];
  drafts: { id: string; body: string }[] = [];
  sent: { to: string[]; subject: string; body: string; inReplyTo?: string }[] =
    [];
  known: Set<string>;
  /** Set to make the next send fail. */
  failNextSend: string | null = null;
  offline = false;

  constructor(inbox: FakeMessage[], known: string[] = []) {
    this.inbox = structuredClone(inbox);
    this.known = new Set(known);
  }

  #summary = (message: FakeMessage): MailSummary => ({
    id: message.id,
    from: message.from,
    subject: message.subject,
    date: message.date,
  });

  #find(id: string) {
    const found = this.inbox.find(message => message.id === id);
    if (!found) throw new Error('That email is no longer in the inbox.');
    return found;
  }

  list({ since, query, page, size }: MailFilter) {
    if (this.offline) return Promise.reject(new Error('Gmail didn’t answer.'));
    const found = this.inbox
      .filter(m => since === undefined || Date.parse(m.date) >= since)
      .filter(
        m =>
          !query ||
          `${m.subject} ${m.from.name} ${m.text}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      )
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
      .map(this.#summary);
    return Promise.resolve(pageOf(found, page, size));
  }

  read(
    id: string,
    options?: { verifyUnsubscribe?: boolean },
  ): Promise<MailMessage> {
    const message = this.#find(id);
    const { unsubscribe } = message;
    return Promise.resolve({
      ...this.#summary(message),
      ...(message.messageId ? { messageId: message.messageId } : {}),
      text: message.text,
      html: message.html ?? null,
      replyTo: message.replyTo ?? message.from,
      unsubscribe: options?.verifyUnsubscribe
        ? unsubscribe
          ? { way: unsubscribe }
          : { reason: 'missing-header' }
        : null,
    });
  }

  unsubscribe(way: Unsubscribe) {
    this.unsubscribed.push(way);
    return Promise.resolve();
  }

  draftReply(input: { id: string; to: string; body: string }) {
    this.#find(input.id);
    this.drafts.push({ id: input.id, body: input.body });
    return Promise.resolve();
  }

  archive(id: string) {
    const message = this.#find(id);
    this.inbox = this.inbox.filter(m => m !== message);
    this.archived.push(message);
    return Promise.resolve();
  }

  #deliver(message: (typeof this.sent)[number]) {
    if (this.failNextSend) {
      const reason = this.failNextSend;
      this.failNextSend = null;
      return Promise.reject(new Error(reason));
    }
    this.sent.push(message);
    return Promise.resolve();
  }

  reply(input: { id: string; to: string; body: string }) {
    const { subject } = this.#find(input.id);
    return this.#deliver({
      to: [input.to],
      subject: `Re: ${subject}`,
      body: input.body,
      inReplyTo: input.id,
    });
  }

  send(input: { to: string[]; subject: string; body: string }) {
    return this.#deliver(input);
  }

  hasEmailed(address: string) {
    return Promise.resolve(this.known.has(address.toLowerCase()));
  }
}
