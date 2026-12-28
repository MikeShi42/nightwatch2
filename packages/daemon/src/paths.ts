import { homedir } from 'node:os';
import { join } from 'node:path';

export const folders = (env: NodeJS.ProcessEnv = process.env) => ({
  /** Files the user can edit. */
  home: env.NIGHTWATCH_HOME ?? join(homedir(), '.nightwatch'),
  data:
    env.NIGHTWATCH_DATA ??
    join(homedir(), 'Library/Application Support/Nightwatch'),
});

export const sockets = (data: string) => ({
  app: join(data, 'app.sock'),
  inspect: join(data, 'inspect.sock'),
});
