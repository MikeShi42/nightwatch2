import { UnstyledButton } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import { Chevron } from './icons.tsx';

/** The emails something is about. Each opens right there. */
export function EmailRows({
  emails,
  drawEmail,
}: {
  emails: { id: string; from: string; subject: string }[];
  drawEmail?: ((id: string, text: string) => ReactNode) | undefined;
}) {
  const [viewing, setViewing] = useState<string | null>(null);
  return (
    <div className="nw-well nw-emails" role="group" aria-label="Emails">
      {emails.map(({ id, from, subject }) => {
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
                  <span className="nw-line">{subject}</span>
                  <span className="nw-line nw-muted">{from}</span>
                </span>
                <Chevron open={open} />
              </UnstyledButton>
            </div>
            {open && <div className="nw-email-text">{drawEmail?.(id, '')}</div>}
          </div>
        );
      })}
    </div>
  );
}
