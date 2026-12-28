import type { Store } from '../store.ts';
import { addressesIn, pageAddress } from './address.ts';

const KEY = 'web:known';
const KEEP = 3000;

/**
 * Addresses that came from somewhere: the user, a search, a page or an email.
 * An agent can't open one it made up, because an email or a page could talk it
 * into writing something private into an address of the sender's own.
 */
export class KnownAddresses {
  #store: Store;

  constructor(store: Store) {
    this.#store = store;
  }

  learn(...from: string[]) {
    const found = from.flatMap(addressesIn);
    if (!found.length) return;
    const known = this.#store.get<string[]>(KEY, []);
    this.#store.set(KEY, [...new Set([...known, ...found])].slice(-KEEP));
  }

  has(address: string): boolean {
    const known = this.#store.get<string[]>(KEY, []);
    return known.includes(pageAddress(address));
  }
}
