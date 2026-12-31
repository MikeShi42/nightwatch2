import type { Flaw } from './web.ts';

/*
 * This runs inside the page, so it can't use anything from outside itself. It
 * looks for what a person would see at once: text that can't be read, or that
 * is in the way of other text.
 */
export function measurePage(): Flaw[] {
  const page = document.getElementById('page');
  if (!page) return [];
  const flaws: Flaw[] = [];
  type Color = [number, number, number, number];

  const dot = document.createElement('canvas');
  dot.width = dot.height = 1;
  const ink = dot.getContext('2d', { willReadFrequently: true });
  const read = new Map<string, Color>();
  /** Any way CSS can say a color, as red, green, blue and how solid it is. */
  const color = (css: string): Color => {
    const known = read.get(css);
    if (known) return known;
    if (!ink) return [0, 0, 0, 0];
    ink.clearRect(0, 0, 1, 1);
    ink.fillStyle = 'transparent';
    ink.fillStyle = css;
    ink.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = ink.getImageData(0, 0, 1, 1).data;
    const found: Color = [r, g, b, a / 255];
    read.set(css, found);
    return found;
  };
  const over = (top: Color, under: Color): Color => {
    const mix = (at: 0 | 1 | 2) => top[at] * top[3] + under[at] * (1 - top[3]);
    return [mix(0), mix(1), mix(2), 1];
  };
  const light = ([r, g, b]: Color) => {
    const part = (value: number) => {
      const c = value / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b);
  };
  const hex = ([r, g, b]: Color) =>
    `#${[r, g, b].map(c => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
  const short = (text: string) => {
    const line = text.replace(/\s+/g, ' ').trim();
    return line.length > 40 ? `${line.slice(0, 39)}…` : line;
  };
  const inSvg = (element: Element) => element instanceof SVGElement;

  /** What is painted behind this text, or null if that can't be told. */
  const behind = (element: Element, x: number, y: number): Color | null => {
    const stack = document.elementsFromPoint(x, y);
    const from = stack.indexOf(element);
    if (from === -1) return null;
    const layers: Color[] = [];
    for (const each of stack.slice(from)) {
      const style = getComputedStyle(each);
      if (style.backgroundImage !== 'none') return null;
      const shape = inSvg(each) && each !== element && !each.matches('svg, g');
      const css = shape ? style.fill : style.backgroundColor;
      if (css.startsWith('url')) return null;
      const layer = color(css);
      layers.push(layer);
      if (layer[3] === 1) break;
    }
    return layers.reduceRight<Color>(
      (under, layer) => over(layer, under),
      [255, 255, 255, 1],
    );
  };
  /** Whether the component chose this color, or it came with the page. */
  const chosen = (element: Element) => {
    for (
      let at: Element | null = element;
      at && at !== page;
      at = at.parentElement
    )
      if (
        (at instanceof HTMLElement || at instanceof SVGElement) &&
        (at.style.color || at.style.fill || at.hasAttribute('fill'))
      )
        return true;
    return false;
  };
  const clips = (element: Element, how: RegExp) => {
    for (
      let at: Element | null = element;
      at && at !== page;
      at = at.parentElement
    )
      if (how.test(getComputedStyle(at).overflowX)) return true;
    return false;
  };

  interface Line {
    text: string;
    node: Text;
    element: Element;
    box: DOMRect;
  }
  const lines: Line[] = [];
  const width = window.innerWidth;
  const walk = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  while (walk.nextNode() && lines.length < 500) {
    const node = walk.currentNode as Text;
    const element = node.parentElement;
    const text = short(node.data);
    // Dots and dashes between words are only decoration.
    if (!element || !/[\p{L}\p{N}]/u.test(text)) continue;
    if (
      !element.checkVisibility({
        visibilityProperty: true,
        opacityProperty: true,
      })
    )
      continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const boxes = [...range.getClientRects()].filter(
      box => box.width > 1 && box.height > 1,
    );
    const [first] = boxes;
    if (!first) continue;
    for (const box of boxes) lines.push({ text, node, element, box });

    const style = getComputedStyle(element);
    const under = behind(
      element,
      first.left + first.width / 2,
      first.top + first.height / 2,
    );
    if (under) {
      let solid = 1;
      for (let at: Element | null = element; at; at = at.parentElement)
        solid *= Number(getComputedStyle(at).opacity);
      const own = color(inSvg(element) ? style.fill : style.color);
      const top = over([own[0], own[1], own[2], own[3] * solid], under);
      const [low = 0, high = 0] = [light(top), light(under)].sort(
        (a, b) => a - b,
      );
      const ratio = (high + 0.05) / (low + 0.05);
      const size = parseFloat(style.fontSize);
      const large =
        size >= 24 || (size >= 18.5 && Number(style.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5))
        flaws.push({
          kind: 'contrast',
          text,
          color: hex(top),
          background: hex(under),
          ratio: Math.round(ratio * 10) / 10,
          chosen: chosen(element),
          severe: ratio < (large ? 2 : 3),
        });
    }
    if (
      boxes.some(box => box.right > width + 1 || box.left < -1) &&
      !clips(element, /auto|scroll|hidden|clip/)
    )
      flaws.push({ kind: 'outside', text });
  }

  const shared = (a: DOMRect, b: DOMRect) => ({
    x: Math.min(a.right, b.right) - Math.max(a.left, b.left),
    y: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
  });
  for (const [index, a] of lines.entries())
    for (const b of lines.slice(index + 1)) {
      if (a.node === b.node) continue;
      const { x, y } = shared(a.box, b.box);
      // Lines set close together share a little of the space around them.
      if (x > 2 && y > Math.min(a.box.height, b.box.height) * 0.4)
        flaws.push({ kind: 'overlap', text: a.text, other: b.text });
    }

  for (const element of page.querySelectorAll<HTMLElement>('*')) {
    if (inSvg(element) || !element.textContent.trim()) continue;
    const style = getComputedStyle(element);
    const text = short(element.innerText);
    if (element.clientWidth > 1) {
      const wide = element.scrollWidth > element.clientWidth + 1;
      const tall = element.scrollHeight > element.clientHeight + 1;
      if (
        (wide && /hidden|clip/.test(style.overflowX)) ||
        (tall && /hidden|clip/.test(style.overflowY))
      )
        flaws.push({ kind: 'cut', text });
      else if (wide && /auto|scroll/.test(style.overflowX))
        flaws.push({ kind: 'scrolls', text });
    }
    // A badge or button right up against the words beside it.
    const drawn =
      color(style.backgroundColor)[3] > 0 ||
      parseFloat(style.borderRightWidth) > 0;
    if (!drawn || style.display.startsWith('table')) continue;
    const box = element.getBoundingClientRect();
    for (const line of lines) {
      if (element.contains(line.element)) continue;
      const { x, y } = shared(box, line.box);
      if (x > -2 && x <= 2 && y > line.box.height / 2)
        flaws.push({ kind: 'touching', text, other: line.text });
    }
  }
  if (!lines.length && page.getBoundingClientRect().height < 2)
    flaws.push({ kind: 'empty' });
  return flaws;
}
