const query = new URLSearchParams(window.location.search);
const name = query.get('eval');

/** Set when this window reviews a finished eval, not the user's own agents. */
export const evalRun = name
  ? { name, agent: query.get('agent') ?? 'main' }
  : null;

if (evalRun) document.title = `Eval: ${evalRun.name}`;
