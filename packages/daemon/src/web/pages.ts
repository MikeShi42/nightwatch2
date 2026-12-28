import type { Clock } from '../clock.ts';
import { pageAddress } from './address.ts';
import type { KnownAddresses } from './known.ts';
import type { Web, WebPage } from './web.ts';

const FRESH = 10 * 60_000;
const KEEP = 20;

/** Pages agents opened, kept a few minutes so reading on asks nothing new. */
export class Pages {
  #web: Web;
  #clock: Clock;
  #known: KnownAddresses;
  #pages = new Map<string, { page: WebPage; at: number }>();

  constructor(options: { web: Web; clock: Clock; known: KnownAddresses }) {
    this.#web = options.web;
    this.#clock = options.clock;
    this.#known = options.known;
  }

  async search(words: string) {
    const found = (await this.#web.search(words)).slice(0, 10);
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
