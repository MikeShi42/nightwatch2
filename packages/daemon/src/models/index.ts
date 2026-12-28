import type { ModelRef } from '@nightwatch/shared';
import { totalmem } from 'node:os';
import { CloudModels } from './cloud.ts';
import { keychain, type Secrets } from '../keychain.ts';
import { Llama } from './llama.ts';
import { ollama } from './ollama.ts';
import { lmStudio, omlx, otherServer } from './servers.ts';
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
}

/** Every place a model can come from, on this Mac and in the cloud. */
export function realModels(options: RealModelOptions): ModelSource {
  const { data, program, secrets = keychain('nightwatch:model') } = options;
  const memory = options.memory ?? Math.round(totalmem() / 2 ** 30);
  const llama = new Llama({ data, program, memory });
  const splash = new Splash({ data });
  const cloud = new CloudModels({ secrets });
  const places = (settings: ModelSettings) =>
    ({
      nightwatch: llama.place(settings),
      ollama: ollama(),
      omlx: omlx(),
      splash,
      lmstudio: lmStudio(),
      server: settings.modelServer ? otherServer(settings.modelServer) : null,
      chatgpt: cloud.place('chatgpt'),
      gemini: cloud.place('gemini'),
    }) satisfies Record<ModelRef['provider'], Place | null>;
  return {
    async list(settings) {
      const groups = await Promise.all(
        Object.values(places(settings)).map(async place => place?.list()),
      );
      return { memory, groups: groups.filter(group => group != null) };
    },
    async open({ provider, id }, settings) {
      const place = places(settings)[provider];
      if (!place) throw new Error('That server is no longer in Settings.');
      // Two big models at once would fill the memory.
      if (provider !== 'nightwatch') await llama.close();
      if (provider !== 'splash') await splash.close();
      return place.open(id);
    },
    download: (id, settings, how) => llama.download(id, settings, how),
    signInToChatGpt: signal => cloud.signInToChatGpt(signal),
    addGeminiKey: key => cloud.addGeminiKey(key),
    signOut: provider => cloud.signOut(provider),
    find: repo => llama.find(repo),
    async close() {
      await Promise.all([llama.close(), splash.close()]);
    },
  };
}
