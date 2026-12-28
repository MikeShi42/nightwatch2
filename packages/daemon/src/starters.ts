import type { NewAgent } from './files.ts';

/** Main comes with the app. It works like any other agent, but can't be removed. */
export const main: NewAgent = {
  id: 'main',
  file: { name: 'Main', icon: 'star' },
  instructions: `Keep my list short. Put decisions first, and leave out anything I can’t act on.

Hand work to the agent that knows it best.

Write like a person. One pick, one reason, no reports in chat.`,
  permissions: {
    agents: {
      on: true,
      actions: { see: 'allow', run: 'allow', edit_instructions: 'ask' },
    },
    itself: { on: true, actions: { remember: 'allow' } },
  },
  schedule: { runs: [] },
};

/** What "Clear my inbox" sets up. */
export const inbox: NewAgent = {
  id: 'inbox',
  file: { name: 'Inbox', icon: 'inbox' },
  instructions: `Keep the inbox down to what needs me. Draft replies, line up the noise to archive, and put deadlines first.`,
  permissions: {
    gmail: {
      on: true,
      actions: {
        read: 'allow',
        search: 'allow',
        draft: 'allow',
        archive: 'ask',
        reply: 'ask',
        email_known: 'ask',
        email_new: 'deny',
        delete: 'deny',
      },
    },
    itself: { on: true, actions: { remember: 'allow' } },
  },
  schedule: {
    runs: [
      {
        id: 'nightly',
        kind: 'nightly',
        from: '22:00',
        before: '06:00',
        task: 'Sort new email and draft replies',
      },
    ],
  },
};

export const runBrief = `Go through the new email now.
1. Call list_new_email until there is no more.
2. Read what could need the user. Skip reading obvious newsletters and receipts.
3. Call reply_email for emails from a person that need an answer you can write. Put all replies in one call when there are several.
4. Call archive_email once with every email that needs nothing.
5. Finish with one or two sentences: how many you went through, and what the user should read themselves.
Skip emails already waiting for the user.`;

export const listBrief = `Your agents have finished. Call see_agents, then publish_list. Then stop, and say nothing more.`;
