import { UnstyledButton } from '@mantine/core';
import type { ReviewEmail } from '@nightwatch/shared';
import { useState, type ReactNode } from 'react';
import { Chevron } from './icons.tsx';

export type DrawEmail = (email: ReviewEmail, archived: boolean) => ReactNode;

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
        const { id, from, subject } = email;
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
                  <span className="nw-line nw-muted">{from}</span>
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
