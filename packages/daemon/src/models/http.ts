import * as v from 'valibot';

export class ServerUnavailable extends Error {}

function networkError(error: unknown, codes: string[]): boolean {
  if (!(error instanceof Error)) return false;
  if (error instanceof AggregateError)
    return (
      error.errors.length > 0 &&
      error.errors.every((each: unknown) => networkError(each, codes))
    );
  return (
    ('code' in error &&
      typeof error.code === 'string' &&
      codes.includes(error.code)) ||
    networkError(error.cause, codes)
  );
}

/** Asks a server on this Mac. `name` is what the user knows it as. */
export async function ask<T extends v.GenericSchema>(
  name: string,
  url: string,
  schema: T,
  init?: RequestInit,
): Promise<v.InferOutput<T>> {
  const request = () =>
    fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      ...init,
    });
  const response = await request()
    .catch((error: unknown) => {
      // The first read after a crash may find a stale connection in the pool.
      if (
        !init?.method &&
        networkError(error, ['UND_ERR_SOCKET', 'ECONNRESET'])
      )
        return request();
      throw error;
    })
    .catch((error: unknown) => {
      // A busy server or another API may already own the port.
      if (networkError(error, ['ECONNREFUSED']))
        throw new ServerUnavailable(
          `${name} isn’t running. Open it, then try again.`,
        );
      // It loads one model at a time when memory is short.
      throw new Error(
        error instanceof Error && error.name === 'TimeoutError'
          ? `${name} is busy, perhaps with another program. Nightwatch will try again.`
          : `${name} isn’t running. Open it, then try again.`,
      );
    });
  if (!response.ok)
    throw new Error(`${name} answered with an error (${response.status}).`);
  return v.parse(schema, await response.json());
}

export const postJson = (body: unknown, timeout: number): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(timeout),
});
