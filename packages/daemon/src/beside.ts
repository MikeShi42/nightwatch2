import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** A program that ships next to the daemon, or where it is while developing. */
export function beside(name: string, developing?: string): string | undefined {
  return [
    `./${name}`,
    `../${name}`,
    ...(developing ? [`../../../${developing}`] : []),
  ]
    .map(place => fileURLToPath(new URL(place, import.meta.url)))
    .find(path => existsSync(path));
}
