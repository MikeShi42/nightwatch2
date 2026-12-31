import { useCallback, useRef } from 'react';

/** Return to a button when the form that replaced it is closed. */
export function useReturnFocus() {
  const returning = useRef(false);
  const trigger = useCallback((button: HTMLButtonElement | null) => {
    if (button && returning.current) {
      returning.current = false;
      button.focus();
    }
  }, []);
  const focusOnReturn = () => {
    returning.current = true;
  };
  return { focusOnReturn, trigger };
}
