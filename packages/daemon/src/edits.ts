import type { Clock } from './clock.ts';
import type { Edit, Store } from './store.ts';

/** How to read and write one thing that can be changed. */
export interface Target {
  read: () => unknown;
  write: (value: unknown) => void;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Every change to how Nightwatch works goes through here, so all can be undone. */
export class Edits {
  #store: Store;
  #clock: Clock;
  #find: (target: string) => Target;

  constructor(options: {
    store: Store;
    clock: Clock;
    find: (target: string) => Target;
  }) {
    this.#store = options.store;
    this.#clock = options.clock;
    this.#find = options.find;
  }

  /** Does it, and remembers how it was. No id means nothing changed. */
  async around<T>(
    change: {
      by: string;
      target: string;
      title: string;
      was?: string;
      now?: string;
    },
    work: () => T | Promise<T>,
  ): Promise<{ result: T; id: number | undefined }> {
    const { by, target, title, was = '', now = '' } = change;
    const thing = this.#find(target);
    const before = thing.read();
    const result = await work();
    const after = thing.read();
    const id = same(before, after)
      ? undefined
      : this.#store.addEdit({
          at: this.#clock.now(),
          by,
          target,
          title,
          before,
          after,
          was,
          now,
          undone: false,
        } satisfies Omit<Edit, 'id'>);
    return { result, id };
  }

  undo(id: number) {
    const edit = this.#store.edit(id);
    if (!edit) throw new Error('That change is gone.');
    if (edit.undone) throw new Error('That was already undone.');
    const thing = this.#find(edit.target);
    if (!same(thing.read(), edit.after))
      throw new Error('This has changed again since. Change it by hand.');
    thing.write(edit.before);
    this.#store.saveEdit({ ...edit, undone: true });
  }
}
