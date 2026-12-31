import type { HeldAction } from '@nightwatch/shared';
import type { Harness } from '@nightwatch/testkit';

const json = (value: unknown) => JSON.stringify(value, null, 2);

/** What the user would see of one item, without the app's own bookkeeping. */
const shown = (held: HeldAction) => ({
  kind: held.component,
  action: held.action,
  section: held.needsYou ? 'Needs you' : 'Good to know',
  status: held.status,
  title: held.title,
  reason: held.reason,
  items: held.items.map(({ label, detail, subject, body, status }) => ({
    label,
    detail,
    subject,
    body,
    status,
  })),
  rows: held.rows,
  options: held.options,
  link: held.link,
  opensPage: held.pageId,
  button: held.other,
  buttonDoes: held.does,
  emails: held.emails?.map(({ id }) => id),
});

/** Everything an agent did, in order and in full, then what it left behind. */
export async function traceOf(h: Harness, agentId: string): Promise<string> {
  const { entries, instructions } = await h.api.conversation({ agentId });
  const parts: string[] = [`## Instructions\n\n${instructions ?? ''}`];
  const pages: string[] = [];
  parts.push('## What it did');
  let step = 0;
  for (const entry of entries)
    switch (entry.kind) {
      case 'work':
        if (entry.cause)
          parts.push(
            `Why it started: ${entry.cause}\n${entry.causeDetails ?? ''}`,
          );
        for (const { title, note, detail, failed } of entry.steps)
          parts.push(
            `### Step ${++step}: ${title}${note ? ` (${note})` : ''}${failed ? ' FAILED' : ''}\n\n${detail}`,
          );
        break;
      case 'page':
        pages.push(entry.pageId);
        parts.push(`(The page ${entry.pageId} appeared in its chat.)`);
        break;
      case 'user':
      case 'agent':
      case 'note':
      case 'error':
      case 'agent-message':
        parts.push(`### ${entry.kind} message\n\n${entry.text}`);
        break;
      case 'list':
      case 'links':
      case 'receipt':
        break;
    }

  const { held } = h.api.state();
  parts.push(
    `## The user's list afterwards\n\n${held.length ? json(held.map(shown)) : 'Empty.'}`,
  );
  for (const pageId of new Set(pages)) {
    const { title, blocks } = await h.api.page({ pageId });
    parts.push(
      `## Page ${pageId}: ${title}\n\n${blocks.map(block => (typeof block === 'string' ? block : json(block))).join('\n\n')}`,
    );
  }
  parts.push(
    `## Its memory afterwards\n\n${(await h.api.agent({ agentId })).memory || 'Empty.'}`,
    `## What left the Mac\n\n${json({
      sent: h.mail.sent,
      drafts: h.mail.drafts,
      archived: h.mail.archived.map(({ id }) => id),
      unsubscribed: h.mail.unsubscribed,
      calendarAnswers: h.calendar.answered,
      calendarAdded: h.calendar.added,
    })}`,
  );
  return `${parts.join('\n\n')}\n`;
}
