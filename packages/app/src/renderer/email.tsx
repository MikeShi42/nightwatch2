import type { Email } from '@nightwatch/shared';
import { useEffect, useState } from 'react';
import { call } from './store.ts';

/**
 * Nothing inside may run, load or go anywhere. The sandbox stops scripts and
 * forms, and this stops pictures that would tell the sender it was opened.
 */
const policy =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
const page = (html: string) =>
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style>body{margin:12px;font:14px/1.5 system-ui;color:#1a1a1a;background:#fff;overflow-wrap:anywhere}img{max-width:100%}</style>${html}`;

const showWhole = (frame: HTMLIFrameElement | null) => {
  frame?.scrollIntoView({ block: 'nearest' });
};

/** An email as its sender made it, or its plain text when that's all there is. */
export function EmailView({ id, text }: { id: string; text: string }) {
  const [email, setEmail] = useState<Email | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let left = false;
    void call('email', { id }).then(
      found => {
        if (!left) setEmail(found);
      },
      // It may be gone from the inbox. The text below is what the agent saw.
      () => {
        if (!left) setGone(true);
      },
    );
    return () => {
      left = true;
    };
  }, [id]);
  if (!email?.html)
    return (
      <div className="nw-text">
        {email?.text ??
          (text ||
            (gone ? 'This email isn’t in your inbox anymore.' : 'Opening'))}
      </div>
    );
  return (
    <>
      <iframe
        className="email"
        title={`Email: ${email.subject}`}
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={page(email.html)}
        // Opened near the bottom, most of it would be out of sight.
        ref={showWhole}
      />
      {/<img[^>]+src\s*=\s*["']?\s*(https?:)?\/\//i.test(email.html) && (
        <small className="nw-muted">
          Pictures are blocked, so the sender can’t tell you opened it.
        </small>
      )}
    </>
  );
}
