/** What agents can see of the public web. They have no cookies or sign-ins. */
export interface Web {
  search(words: string): Promise<SearchResult[]>;
  open(url: string): Promise<WebPage>;
  /** Fills in a form and sends it. Never tried twice. */
  submit(form: FilledForm): Promise<WebPage>;
  close(): void;
}

export interface SearchResult {
  title: string;
  url: string;
  text: string;
}

export interface WebPage {
  /** Where it ended up, after any redirect. */
  url: string;
  title: string;
  text: string;
  links: { text: string; url: string }[];
  /** What the page says about what it sells, made for search engines. */
  products: {
    name: string;
    price: string;
    currency: string;
    available: string;
  }[];
  forms: WebForm[];
}

export interface WebForm {
  button: string;
  fields: FormField[];
}

export interface FormField {
  /** The field's own name, which stays the same between visits. */
  name: string;
  label: string;
  kind: string;
  required: boolean;
  options?: string[];
}

export interface FilledForm {
  url: string;
  /** Which form on the page, from 0. */
  form: number;
  values: { name: string; value: string }[];
}

/** Between the daemon and the hidden browser. */
export type BrowserRequest = { id: number } & (
  | { do: 'search'; words: string }
  | { do: 'open'; url: string }
  | { do: 'submit'; form: FilledForm }
);
export type BrowserReply = { id: number } & (
  { value: unknown } | { error: string }
);
