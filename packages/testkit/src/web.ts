import type {
  Drawing,
  FilledForm,
  Look,
  SearchResult,
  Web,
  WebPage,
} from '@nightwatch/daemon/web';

/** A little internet, made up by the test. */
export class FakeWeb implements Web {
  results: SearchResult[] = [];
  pages = new Map<string, WebPage>();
  opened: string[] = [];
  searched: string[] = [];
  submitted: FilledForm[] = [];
  drawings: Drawing[] = [];
  /** How a drawing comes out. */
  look: (drawing: Drawing) => Partial<Look> = () => ({});
  /** Set to make everything fail, as when offline. */
  broken: string | undefined;

  /** Puts a page up. */
  page(url: string, text: string, more: Partial<WebPage> = {}) {
    this.pages.set(url, {
      url,
      title: 'A page',
      text,
      links: [],
      products: [],
      forms: [],
      ...more,
    });
  }

  #up<T>(value: T | undefined): Promise<T> {
    return this.broken || value === undefined
      ? Promise.reject(new Error(this.broken ?? 'The page didn’t open.'))
      : Promise.resolve(value);
  }

  search(words: string) {
    this.searched.push(words);
    return this.#up(this.results);
  }
  open(url: string) {
    this.opened.push(url);
    return this.#up(this.pages.get(url));
  }
  submit(form: FilledForm) {
    this.submitted.push(form);
    return this.#up(this.pages.get(form.url)).then(page => ({
      ...page,
      title: 'Thanks',
      text: 'We got it.',
    }));
  }
  draw(drawing: Drawing) {
    this.drawings.push(drawing);
    return this.#up<Look>({
      errors: [],
      flaws: [],
      ...(drawing.picture ? { picture: 'cGljdHVyZQ==' } : {}),
      ...this.look(drawing),
    });
  }
  close() {
    // Nothing is open.
  }
}
