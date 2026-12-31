import type { FilledForm, SearchResult, WebPage } from './web.ts';

/*
 * These run inside the page, so they can't use anything from outside
 * themselves. They run apart from the page's own scripts.
 */

export function readPage(): WebPage {
  const clean = (text: string | null | undefined) =>
    (text ?? '')
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  const line = (text: string | null | undefined) =>
    clean(text).replace(/\s+/g, ' ').slice(0, 200);
  const main = document.querySelector<HTMLElement>('main, [role=main]');
  const whole = clean((document.body as HTMLElement | null)?.innerText);
  const part = clean(main?.innerText);
  const seen = new Set<string>();
  const links: WebPage['links'] = [];
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const text = line(link.innerText || link.getAttribute('aria-label'));
    const url = link.href.split('#')[0] ?? '';
    if (!text || !/^https?:/.test(url) || seen.has(url)) continue;
    seen.add(url);
    links.push({ text, url });
    if (links.length === 400) break;
  }

  const products: WebPage['products'] = [];
  const collect = (value: unknown, depth: number) => {
    if (!value || typeof value !== 'object' || depth > 6) return;
    if (Array.isArray(value)) {
      for (const each of value) collect(each, depth + 1);
      return;
    }
    const node = value as Record<string, unknown>;
    if ([node['@type']].flat().includes('Product')) {
      for (const offer of [node.offers].flat() as (
        Record<string, unknown> | undefined
      )[]) {
        if (!offer) continue;
        const price = offer.price ?? offer.lowPrice;
        if (typeof price !== 'string' && typeof price !== 'number') continue;
        const word = (from: unknown) =>
          typeof from === 'string' ? line(from) : '';
        products.push({
          name: word(node.name),
          price: String(price),
          currency: word(offer.priceCurrency),
          available: word(offer.availability).replace(/^.*\//, ''),
        });
      }
      return;
    }
    for (const each of Object.values(node)) collect(each, depth + 1);
  };
  for (const data of document.querySelectorAll(
    'script[type="application/ld+json"]',
  ))
    try {
      collect(JSON.parse(data.textContent), 0);
    } catch {
      // Many pages get this wrong. The text is still there.
    }

  const forms: WebPage['forms'] = [...document.forms].map(form => ({
    button: line(
      form.querySelector<HTMLElement>('button[type=submit], button:not([type])')
        ?.innerText ??
        form.querySelector<HTMLInputElement>('input[type=submit]')?.value,
    ),
    fields: [...form.elements].flatMap(element => {
      if (
        !(
          element instanceof HTMLInputElement ||
          element instanceof HTMLSelectElement ||
          element instanceof HTMLTextAreaElement
        ) ||
        !element.name ||
        element.disabled ||
        ['hidden', 'submit', 'button', 'image', 'reset'].includes(element.type)
      )
        return [];
      const options =
        element instanceof HTMLSelectElement
          ? [...element.options].map(option => line(option.text))
          : element.type === 'radio'
            ? [element.value]
            : undefined;
      return [
        {
          name: element.name,
          label: line(
            element.labels?.[0]?.innerText ??
              element.getAttribute('aria-label') ??
              element.getAttribute('placeholder') ??
              element.name,
          ),
          kind: /^cc-/.test(element.autocomplete) ? 'card' : element.type,
          required: element.required,
          ...(options ? { options: options.slice(0, 1000) } : {}),
        },
      ];
    }),
  }));
  return {
    url: location.href,
    title: line(document.title),
    text: (part.length > 400 ? part : whole).slice(0, 1_000_000),
    links,
    products: products.slice(0, 100),
    forms,
  };
}

/** Fills in and sends. Throws before sending if the form isn't what it was. */
export function sendForm({ form: index, values }: FilledForm): void {
  const form = document.forms[index];
  if (!form) throw new Error('The form is gone from the page.');
  for (const { name, value } of values) {
    const found = [...form.elements].filter(
      element =>
        (element instanceof HTMLInputElement ||
          element instanceof HTMLSelectElement ||
          element instanceof HTMLTextAreaElement) &&
        element.name === name,
    ) as (HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)[];
    const [first] = found;
    if (!first) throw new Error(`The form no longer asks for “${name}”.`);
    if (first instanceof HTMLSelectElement) {
      const option = [...first.options].find(
        ({ text, value: own }) => text.trim() === value || own === value,
      );
      if (!option) throw new Error(`“${value}” isn’t a choice for “${name}”.`);
      first.value = option.value;
    } else if (first.type === 'radio') {
      const choice = found.find(each => each.value === value);
      if (!choice) throw new Error(`“${value}” isn’t a choice for “${name}”.`);
      (choice as HTMLInputElement).checked = true;
    } else if (first.type === 'checkbox') {
      (first as HTMLInputElement).checked = /^(yes|true|on|1)$/i.test(value);
    } else {
      // Set as typing would, so pages that keep their own copy notice.
      const kind =
        first instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement
          : HTMLInputElement;
      Object.getOwnPropertyDescriptor(kind.prototype, 'value')?.set?.call(
        first,
        value,
      );
    }
    first.dispatchEvent(new Event('input', { bubbles: true }));
    first.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (!form.checkValidity()) {
    const missing = [...form.elements].find(
      element =>
        'validity' in element && !(element as HTMLInputElement).validity.valid,
    ) as HTMLInputElement | undefined;
    throw new Error(
      `The form needs “${missing?.labels?.[0]?.innerText ?? missing?.name ?? 'more'}”.`,
    );
  }
  form.requestSubmit();
}

export function readResults(): SearchResult[] {
  return [...document.querySelectorAll('.result:not(.result--ad)')].flatMap(
    result => {
      const link = result.querySelector<HTMLAnchorElement>('a.result__a');
      if (!link) return [];
      const url = new URL(link.href).searchParams.get('uddg') ?? link.href;
      return [
        {
          title: link.innerText.trim(),
          url,
          text:
            result
              .querySelector<HTMLElement>('.result__snippet')
              ?.innerText.trim() ?? '',
        },
      ];
    },
  );
}
