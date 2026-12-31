import type { ModelRef } from '@nightwatch/shared';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { CloudModels } from './cloud.ts';
import { readLocalHardware } from './hardware.ts';
import { keychain, type Secrets } from '../keychain.ts';
import { Llama } from './llama.ts';
import { ollama } from './ollama.ts';
import { findProgram, ServerLaunch } from './server-launch.ts';
import {
  lmStudio,
  omlx,
  omlxAddress,
  otherServer,
  thisMac,
} from './servers.ts';
import type { ModelSettings, ModelSource, Place } from './source.ts';
import { Splash } from './splash.ts';

export { modelLabel, ollama } from './ollama.ts';
export type * from './source.ts';

export interface RealModelOptions {
  data: string;
  /** The bundled llama-server. */
  program: string;
  memory?: number;
  secrets?: Secrets;
  /** When false, only servers that are already running are used. */
  startServers?: boolean;
}

/** Every place a model can come from, on this Mac and in the cloud. */
export function realModels(options: RealModelOptions): ModelSource {
  const {
    data,
    program,
    secrets = keychain('nightwatch:model'),
    startServers = true,
  } = options;
  const hardware = readLocalHardware();
  const memory = options.memory ?? Math.round(hardware.memoryBytes / 2 ** 30);
  const llama = new Llama({ data, program, memory });
  const splash = new Splash({ data, startServers });
  const cloud = new CloudModels({ secrets });
  const ollamaLaunch = new ServerLaunch({
    name: 'Ollama',
    log: join(data, 'ollama.log'),
    program: () => {
      const command = findProgram(
        'ollama',
        '/Applications/Ollama.app/Contents/Resources/ollama',
      );
      return command
        ? { command, args: ['serve'], env: { OLLAMA_HOST: '127.0.0.1:11434' } }
        : undefined;
    },
  });
  const studioLaunch = new ServerLaunch({
    name: 'LM Studio',
    log: join(data, 'lmstudio.log'),
    program: () => {
      const command = findProgram('lms', join(homedir(), '.lmstudio/bin/lms'));
      return command
        ? {
            command,
            args: ['server', 'start', '--port', '1234', '--bind', '127.0.0.1'],
          }
        : undefined;
    },
  });
  const omlxLaunch = new Map<string, ServerLaunch>();
  const customLaunch = new Map<string, ServerLaunch>();
  const omlxPlace = () => {
    const url = omlxAddress();
    let launch = omlxLaunch.get(url);
    if (!launch) {
      launch = new ServerLaunch({
        name: 'oMLX',
        log: join(data, 'omlx.log'),
        program: () => {
          const command = findProgram(
            'omlx',
            join(homedir(), '.omlx/bin/omlx'),
          );
          return command
            ? {
                command,
                args: [
                  'serve',
                  '--host',
                  '127.0.0.1',
                  '--port',
                  new URL(url).port || '80',
                ],
              }
            : undefined;
        },
      });
      omlxLaunch.set(url, launch);
    }
    return omlx(url, launch);
  };
  const serverPlace = ({ modelServer, modelServerStartup }: ModelSettings) => {
    if (!modelServer) return null;
    if (modelServerStartup?.address !== modelServer || !thisMac(modelServer))
      return otherServer(modelServer);
    const { command, args } = modelServerStartup;
    const key = JSON.stringify([modelServer, command, args]);
    let launch = customLaunch.get(key);
    if (!launch) {
      launch = new ServerLaunch({
        name: new URL(modelServer).host,
        log: join(data, 'model-server.log'),
        program: () => ({ command, args }),
        timeout: 120_000,
      });
      customLaunch.set(key, launch);
    }
    return otherServer(modelServer, launch);
  };
  const places = (
    settings: ModelSettings,
  ): Record<ModelRef['provider'], Place | null> => ({
    nightwatch: llama.place(settings),
    ollama: ollama(undefined, ollamaLaunch),
    omlx: omlxPlace(),
    splash,
    lmstudio: lmStudio(undefined, studioLaunch),
    server: serverPlace(settings),
    chatgpt: cloud.place('chatgpt'),
    gemini: cloud.place('gemini'),
  });
  // Model switches can come from the picker, a download, or a waiting agent.
  let opening: Promise<unknown> = Promise.resolve();
  const closing = new AbortController();
  return {
    async list(settings) {
      const groups = await Promise.all(
        Object.values(places(settings)).map(async place => place?.list()),
      );
      return {
        memory,
        hardware,
        groups: groups.filter(group => group != null),
      };
    },
    open({ provider, id }, settings, startup) {
      const next = opening.then(async () => {
        closing.signal.throwIfAborted();
        const place = places(settings)[provider];
        if (!place) throw new Error('That server is no longer in Settings.');
        // Two big models at once would fill the memory.
        if (provider !== 'nightwatch') await llama.close();
        if (provider !== 'splash') await splash.close();
        closing.signal.throwIfAborted();
        return place.open(
          id,
          startServers ? startup : { automatic: () => false },
        );
      });
      opening = next.catch(() => undefined);
      return next;
    },
    async start(provider, settings) {
      closing.signal.throwIfAborted();
      if (!startServers)
        throw new Error('Starting servers is off here. Start it yourself.');
      const place = places(settings)[provider];
      if (!place?.start) throw new Error('Nightwatch can’t start that server.');
      await place.start();
    },
    download: (id, settings, how) => llama.download(id, settings, how),
    signInToChatGpt: signal => cloud.signInToChatGpt(signal),
    addGeminiKey: key => cloud.addGeminiKey(key),
    signOut: provider => cloud.signOut(provider),
    find: repo => llama.find(repo),
    async close() {
      closing.abort(new Error('Nightwatch is closing.'));
      await Promise.all([
        llama.close(),
        splash.close(),
        ...[
          ollamaLaunch,
          studioLaunch,
          ...omlxLaunch.values(),
          ...customLaunch.values(),
        ].map(launch => launch.close()),
      ]);
    },
  };
}
