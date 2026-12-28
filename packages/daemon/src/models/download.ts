import { createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
} from 'node:fs';
import { open } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';

/** Worth trying again by itself. */
export class CutOff extends Error {
  constructor(cause?: unknown) {
    super('The download was cut off. Check your connection.', { cause });
  }
}

/** Left free on the disk, so a download never fills it up. */
const SPARE = 5e9;
const gigabytes = (bytes: number) => `${Math.ceil(bytes / 1e9)} GB`;

/**
 * Fetches a big file and only gives it its real name once every byte is
 * checked. A try that stopped halfway carries on where it was.
 */
export async function download(options: {
  url: string;
  path: string;
  size: number;
  sha256: string;
  signal: AbortSignal;
  progress: (done: number) => void;
  free?: (folder: string) => number;
}): Promise<void> {
  const { url, path, size, sha256, signal, progress } = options;
  if (existsSync(path)) return;
  const folder = dirname(path);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const partial = `${path}.part`;
  let done = existsSync(partial) ? statSync(partial).size : 0;
  if (done > size) {
    rmSync(partial);
    done = 0;
  }
  const { bavail, bsize } = statfsSync(folder);
  const free = options.free?.(folder) ?? bavail * bsize;
  const missing = size - done + SPARE - free;
  if (missing > 0)
    throw new Error(
      `There isn’t enough room on this Mac. Free up ${gigabytes(missing)}, then try again.`,
    );

  const hash = createHash('sha256');
  if (done)
    await pipeline(createReadStream(partial), hash, { end: false, signal });
  progress(done);
  if (done < size) {
    const response = await fetch(url, {
      signal,
      headers: done ? { Range: `bytes=${done}-` } : {},
    }).catch((error: unknown) => {
      signal.throwIfAborted();
      throw new CutOff(error);
    });
    if (response.status >= 500) throw new CutOff(response.status);
    if (!response.ok || !response.body)
      throw new Error(`The download didn’t start (${response.status}).`);
    if (done && response.status !== 206) {
      // The server started over, so this file has to as well.
      await response.body.cancel();
      rmSync(partial);
      return download(options);
    }
    // Each piece is written before the next is read, so a cut loses nothing.
    const file = await open(partial, 'a', 0o600);
    try {
      for await (const chunk of response.body) {
        done += chunk.length;
        if (done > size) break;
        hash.update(chunk);
        await file.write(chunk);
        progress(done);
      }
    } catch (error) {
      signal.throwIfAborted();
      throw (error as NodeJS.ErrnoException).code === 'ENOSPC'
        ? new Error('This Mac’s disk is full.')
        : new CutOff(error);
    } finally {
      await file.close();
    }
    if (done < size) throw new CutOff();
  }
  if (done > size || hash.digest('hex') !== sha256) {
    rmSync(partial, { force: true });
    throw new Error('The file arrived damaged, so it was deleted.');
  }
  renameSync(partial, path);
}
