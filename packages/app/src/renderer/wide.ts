import { useSyncExternalStore } from 'react';

/** Room for the list beside the chat, with the agents on the left. */
const room = () => window.matchMedia('(min-width: 1080px)');

export const useWide = () =>
  useSyncExternalStore(
    changed => {
      const query = room();
      query.addEventListener('change', changed);
      return () => {
        query.removeEventListener('change', changed);
      };
    },
    () => room().matches,
  );
