import type { TokenCount } from './protocol.ts';

const small = [
  'No',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
];

/** The list's headline. The app writes it, so it always matches what is left. */
export function needsYouTitle(left: number): string {
  if (left === 0) return 'Nothing else needs you';
  const count = small[left] ?? String(left);
  return left === 1 ? 'One thing needs you' : `${count} things need you`;
}

/** The same, for someone back after days away. */
export function stillMattersTitle(left: number): string {
  if (left === 0) return 'Nothing needs you now';
  return left === 1
    ? 'One thing still matters'
    : `${small[left] ?? String(left)} things still matter`;
}

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

export const formatTokens = (tokens: number) =>
  Math.round(tokens).toLocaleString('en-US');

export const totalTokens = ({ input, cached, output }: TokenCount) =>
  input + cached + output;
