import { useEffect } from 'react';
import { call } from './store.ts';

const MINUTE = 60_000;

/**
 * Tells the daemon the user is here, at most once a minute. A window left open
 * on an empty desk doesn't count, so it takes a hand on the mouse or a key.
 */
export function usePresence() {
  useEffect(() => {
    let last = -MINUTE;
    const here = () => {
      if (document.hidden || performance.now() - last < MINUTE) return;
      last = performance.now();
      // Missing one is fine. The next move says it again.
      call('seen').catch(() => undefined);
    };
    const signs = ['pointermove', 'pointerdown', 'keydown', 'focus'];
    for (const sign of signs) window.addEventListener(sign, here);
    // Opening the window is a sign too.
    here();
    return () => {
      for (const sign of signs) window.removeEventListener(sign, here);
    };
  }, []);
}
