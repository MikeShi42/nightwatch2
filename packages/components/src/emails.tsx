import { UnstyledButton } from '@mantine/core';
import type { ReviewEmail } from '@nightwatch/shared';
import { useState, type ReactNode } from 'react';
import { Chevron } from './icons.tsx';

export type DrawEmail = (email: ReviewEmail, archived: boolean) => ReactNode;

/** "Mon, Dec 28, 8:00 AM", with the year when it isn't this one. */
function sentAt(date: string) {
  const sent = new Date(date);
  return sent.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(sent.getFullYear() === new Date().getFullYear()
      ? {}
      : { year: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** The line under an email's title, with when it was sent at its end. */
export function EmailByline({
  date,
  children,
}: {
  date: string;
  children: ReactNode;
}) {
  return (
    <span className="nw-email-byline nw-muted">
      <span className="nw-line">{children}</span>
      {date && <time dateTime={date}>{sentAt(date)}</time>}
    </span>
  );
}

/** The emails something is about. Each opens right there. */
export function EmailRows({
  emails,
  drawEmail,
  archived = false,
}: {
  emails: ReviewEmail[];
  drawEmail?: DrawEmail | undefined;
  archived?: boolean;
}) {
  const [viewing, setViewing] = useState<string | null>(null);
  return (
    <div className="nw-well nw-emails" role="group" aria-label="Emails">
      {emails.map(email => {
        const { id, from, subject, date } = email;
        const open = viewing === id;
        return (
          <div key={id} className="nw-batch-item">
            <div className="nw-batch-row">
              <UnstyledButton
                type="button"
                aria-expanded={open}
                onClick={() => {
                  setViewing(open ? null : id);
                }}
              >
                <span className="nw-grow">
                  <span className="nw-line">{subject || '(No subject)'}</span>
                  <EmailByline date={date}>{from}</EmailByline>
                </span>
                <Chevron open={open} />
              </UnstyledButton>
            </div>
            {open && (
              <div className="nw-email-text">
                {drawEmail?.(email, archived)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
