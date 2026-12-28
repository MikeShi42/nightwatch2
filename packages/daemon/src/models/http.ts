import * as v from 'valibot';

/** Asks a server on this Mac. `name` is what the user knows it as. */
export async function ask<T extends v.GenericSchema>(
  name: string,
  url: string,
  schema: T,
  init?: RequestInit,
): Promise<v.InferOutput<T>> {
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    ...init,
  }).catch((error: unknown) => {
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
