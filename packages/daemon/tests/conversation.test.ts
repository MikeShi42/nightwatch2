import type { ConversationView } from '@flue/sdk';
import { startHarness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';
import { toConversation } from '../src/conversation.ts';

/** What is shown while the model is still writing these tool calls. */
function whileWriting(...names: string[]) {
  const view = {
    conversation: {},
    entries: [],
    docs: {
      'pi.live': {
        run: { taskId: 1 },
        generation: {
          attempt: 1,
          message: {
            role: 'assistant',
            content: names.map(name => ({
              type: 'toolCall',
              id: name,
              name,
              arguments: {},
            })),
            usage: { totalTokens: 0 },
            stopReason: 'pending',
            timestamp: 1,
          },
        },
      },
    },
  } as unknown as ConversationView;
  return toConversation('inbox', view).entries.flatMap(entry =>
    entry.kind === 'work' ? entry.steps : [],
  );
}

test('what is still being made doesn’t look like it failed', () => {
  expect(
    whileWriting('show_page', 'build_tool', 'build_component'),
  ).toMatchObject([
    { title: 'Making a page', note: '', failed: false },
    { title: 'Building a tool', note: '', failed: false },
    { title: 'Building a part for its pages', note: '', failed: false },
  ]);
});

test('work isn’t over while the model writes a later step', () => {
  const search = (id: string, words: string, stopReason: string) => ({
    role: 'assistant',
    content: [
      { type: 'toolCall', id, name: 'search_web', arguments: { words } },
    ],
    usage: { totalTokens: 0 },
    stopReason,
    timestamp: 1,
  });
  const first = {
    id: 1,
    kind: 'pi.assistant',
    model: [search('first', 'SFO to Shanghai', 'toolUse')],
  };
  const work = (generation?: object) =>
    toConversation('inbox', {
      conversation: {},
      entries: [first],
      docs: { 'pi.live': { run: { taskId: 1 }, generation } },
    } as unknown as ConversationView).entries;

  expect(work()).toMatchObject([{ kind: 'work', endedAt: 1 }]);
  expect(
    work({ attempt: 1, message: search('second', 'SFO to Cheng', 'pending') }),
  ).toMatchObject([
    {
      kind: 'work',
      steps: [{ id: 'first' }, { id: 'second' }],
      endedAt: null,
    },
  ]);
});

test('a page that was refused says it didn’t work', async () => {
  await using h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  h.model.script(
    'Mailroom',
    [
      {
        call: 'show_page',
        args: {
          name: 'Flights',
          headline: 'Fly out March 29',
          body: 'Two stops.',
          replaces: 'nothing',
        },
      },
    ],
    'OK.',
  );
  await h.api.send({ agentId: 'inbox', text: 'Go on.' });
  await h.daemon.idle();
  expect(h.model.heard('Mailroom').at(-1)).toContain('Not shown.');
  const { entries } = await h.api.conversation({ agentId: 'inbox' });
  expect(entries.find(entry => entry.kind === 'work')).toMatchObject({
    steps: [{ title: 'Tried to make a page', note: 'Didn’t work' }],
  });
});
