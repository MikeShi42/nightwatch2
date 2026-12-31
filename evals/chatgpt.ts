import { keychain, type Secrets } from '@nightwatch/daemon';

/** Pi's name for ChatGPT, which the Keychain entry is filed under. */
const entry = 'openai';
/** The app refreshes a sign-in with less than this left. */
const margin = 5 * 60_000;

interface SignIn {
  type: string;
  expires: number;
  refresh: string;
}

/**
 * A copy of the app's ChatGPT sign-in that can be used but not changed.
 * Refreshing it here would replace the refresh token a running Nightwatch
 * remembers and sign it out, so the copy has none. Writes stay in memory.
 */
export async function borrowChatGpt(
  source: Secrets = keychain('nightwatch:model'),
): Promise<Secrets> {
  const text = await source.read(entry);
  if (!text) throw new Error('Sign in to ChatGPT in Nightwatch first.');
  const signIn = JSON.parse(text) as SignIn;
  if (signIn.type !== 'oauth' || signIn.expires <= Date.now() + margin)
    throw new Error(
      'The ChatGPT sign-in needs refreshing. Send a message with a ChatGPT model in Nightwatch, then try again.',
    );
  const held = new Map([[entry, JSON.stringify({ ...signIn, refresh: '' })]]);
  return {
    read: name => Promise.resolve(held.get(name)),
    write(name, value) {
      if (value === undefined) held.delete(name);
      else held.set(name, value);
      return Promise.resolve();
    },
  };
}
