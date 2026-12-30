import type { Clock } from '../clock.ts';
import { pageAddress } from './address.ts';
import type { KnownAddresses } from './known.ts';
import { SEARCH_RESULTS } from './search.ts';
import type { SearchResult, Web, WebPage } from './web.ts';

const FRESH = 10 * 60_000;
const KEEP = 20;

/** Pages agents opened, kept a few minutes so reading on asks nothing new. */
export class Pages {
  #web: Web;
  #search: (words: string) => Promise<SearchResult[]>;
  #clock: Clock;
  #known: KnownAddresses;
  #pages = new Map<string, { page: WebPage; at: number }>();

  constructor(options: {
    web: Web;
    clock: Clock;
    known: KnownAddresses;
    search: (words: string) => Promise<SearchResult[]>;
  }) {
    this.#web = options.web;
    this.#clock = options.clock;
    this.#known = options.known;
    this.#search = options.search;
  }

  async search(words: string) {
    const found: SearchResult[] = [];
    const seen = new Set<string>();
    for (const result of await this.#search(words)) {
      let url: string;
      try {
        url = pageAddress(result.url);
      } catch {
        continue;
      }
      if (seen.has(url)) continue;
      seen.add(url);
      found.push({ ...result, url });
      if (found.length === SEARCH_RESULTS) break;
    }
    this.#known.learn(...found.map(({ url }) => url));
    return found;
  }

  async open(address: string): Promise<WebPage> {
    const url = pageAddress(address);
    const kept = this.#pages.get(url);
    if (kept && this.#clock.now() - kept.at < FRESH) return kept.page;
    const page = await this.#web.open(url);
    this.#known.learn(page.url, ...page.links.map(link => link.url));
    this.#pages.delete(url);
    this.#pages.set(url, { page, at: this.#clock.now() });
    for (const old of [...this.#pages.keys()].slice(0, -KEEP))
      this.#pages.delete(old);
    return page;
  }

  submit = this.#submit.bind(this);
  #submit(form: Parameters<Web['submit']>[0]) {
    this.#pages.delete(pageAddress(form.url));
    return this.#web.submit(form);
  }
}
