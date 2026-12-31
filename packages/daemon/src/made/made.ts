import {
  componentName,
  toolName,
  type MadeFile,
  type MadeKind,
} from '@nightwatch/shared';
import type { Clock } from '../clock.ts';
import type { Files } from '../files.ts';
import type { Store, Version } from '../store.ts';

export type MadeThing = MadeFile & { code: string };

/**
 * What agents have built. The files are what runs, and the user can edit them.
 * Every version is remembered, with how often it was used and how it failed.
 */
export class Made {
  #files: Files;
  #store: Store;
  #clock: Clock;

  constructor(options: { files: Files; store: Store; clock: Clock }) {
    this.#files = options.files;
    this.#store = options.store;
    this.#clock = options.clock;
  }

  names = (agentId: string, kind: MadeKind) =>
    this.#files.madeNames(agentId, kind);

  /** Names become file names, so anything else is a thing it doesn't have. */
  get = (agentId: string, kind: MadeKind, name: string) =>
    (kind === 'tool' ? toolName : componentName).test(name)
      ? this.#files.made(agentId, kind, name)
      : undefined;

  /** The version in use. An edit made by hand becomes a version here. */
  current(agentId: string, kind: MadeKind, name: string): Version | undefined {
    const thing = this.get(agentId, kind, name);
    if (!thing) return undefined;
    const data = JSON.stringify(thing);
    const latest = () => this.#store.versions(agentId, kind, name)[0];
    if (latest()?.data !== data)
      this.#store.addVersion({
        agentId,
        kind,
        name,
        at: this.#clock.now(),
        data,
      });
    return latest();
  }

  save(agentId: string, kind: MadeKind, name: string, thing: MadeThing) {
    // Keep what a person changed by hand before writing over it.
    this.current(agentId, kind, name);
    this.#files.setMade(agentId, kind, name, thing);
    return this.current(agentId, kind, name);
  }

  restore(id: number): Version {
    const version = this.#store.version(id);
    if (!version) throw new Error('That version is gone.');
    const { agentId, kind, name, data } = version;
    this.save(agentId, kind, name, JSON.parse(data) as MadeThing);
    return version;
  }

  remove(agentId: string, kind: MadeKind, name: string) {
    this.current(agentId, kind, name);
    this.#files.removeMade(agentId, kind, name);
  }

  used(
    agentId: string,
    kind: MadeKind,
    name: string,
    error: string | null = null,
  ) {
    const version = this.current(agentId, kind, name);
    if (version) this.#store.useVersion(version.id, this.#clock.now(), error);
  }

  versions = (agentId: string, kind: MadeKind, name: string) =>
    this.#store.versions(agentId, kind, name);

  /** Everything one agent has built, with how it is doing. */
  all = (agentId: string) =>
    (['tool', 'component'] as const).flatMap(kind =>
      this.names(agentId, kind).flatMap(name => {
        const thing = this.get(agentId, kind, name);
        const version = this.current(agentId, kind, name);
        if (!thing || !version) return [];
        return [
          {
            kind,
            name,
            title: thing.title,
            about: thing.about,
            inputs: thing.inputs,
            code: thing.code,
            uses: this.versions(agentId, kind, name).reduce(
              (sum, { uses }) => sum + uses,
              0,
            ),
            error: version.error,
          },
        ];
      }),
    );
}
