import type { Provider } from '@earendil-works/pi-ai';
import type {
  ModelFile,
  ModelGroup,
  ModelList,
  ModelRef,
  Settings,
} from '@nightwatch/shared';
import type { SearchResult } from '../web/web.ts';

/** The part of settings.json that says which models there are. */
export type ModelSettings = Pick<
  Settings,
  'models' | 'modelServer' | 'modelServerStartup'
>;

export interface ModelStartup {
  /** The user explicitly asked to use this model now. */
  manual?: boolean;
  /** Read again before later requests so the preference applies immediately. */
  automatic: () => boolean;
}

export interface OpenModel {
  provider: Provider;
  /** The provider's own name for it. */
  id: string;
  label: string;
}

/** Everything that can answer an agent, on this Mac or not. */
export interface ModelSource {
  list(settings: ModelSettings): Promise<ModelList>;
  /** Loads a model, so what's wrong with it shows now and not at night. */
  open(
    ref: ModelRef,
    settings: ModelSettings,
    startup?: ModelStartup,
  ): Promise<OpenModel>;
  start?(
    provider: ModelRef['provider'],
    settings: ModelSettings,
  ): Promise<void>;
  /** Carries on from where an earlier try stopped. */
  download(
    id: string,
    settings: ModelSettings,
    options: { signal: AbortSignal; progress: (done: number) => void },
  ): Promise<void>;
  signInToChatGpt(signal: AbortSignal): Promise<void>;
  chatGptSearchReady(): Promise<boolean>;
  searchWithChatGpt(ref: ModelRef, words: string): Promise<SearchResult[]>;
  addGeminiKey(key: string): Promise<void>;
  signOut(provider: 'chatgpt' | 'gemini'): Promise<void>;
  find(repo: string): Promise<ModelFile>;
  close(): Promise<void>;
}

/** One place models come from. */
export interface Place {
  /** Null when there is nothing of the kind on this Mac. */
  list(): Promise<ModelGroup | null>;
  open(id: string, startup?: ModelStartup): Promise<OpenModel>;
  start?(): Promise<void>;
}
