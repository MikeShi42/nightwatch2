import { useCallback, useState } from 'react';

/** Runs something that can fail, and keeps what went wrong for the screen. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const act = useCallback((work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    void work()
      .catch((error: unknown) => {
        setProblem(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        setBusy(false);
      });
  }, []);
  return { busy, problem, act };
}
