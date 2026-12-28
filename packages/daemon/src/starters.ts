import type { Permissions } from '@nightwatch/shared';
import type { NewAgent } from './files.ts';

export const agentIcons = ['house', 'briefing', 'money', 'deals'];

const itself: Permissions[string] = {
  on: true,
  actions: { edit: 'allow', remember: 'allow', more_access: 'ask' },
};

/** What an account starts with once it is switched on for an agent. */
export const startingAccess = {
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
  calendar: {
    on: true,
    actions: {
      see: 'allow',
      guests: 'allow',
      add: 'ask',
      move: 'ask',
      answer: 'ask',
      invite: 'deny',
    },
  },
} as const satisfies Record<string, Permissions[string]>;

/** The accounts an agent can be given. */
export type AccountId = keyof typeof startingAccess;

/** Where every new agent starts: it can look, and asks before it acts. */
export const newAgentPermissions = (accounts: AccountId[]): Permissions => ({
  ...Object.fromEntries(
    Object.entries(startingAccess).filter(([id]) =>
      accounts.includes(id as AccountId),
    ),
  ),
  agents: {
    on: true,
    actions: {
      see: 'allow',
      message: 'allow',
      run: 'deny',
      create_temporary: 'allow',
      create_asked: 'ask',
      create_unasked: 'ask',
      edit_instructions: 'deny',
      change_permissions: 'deny',
      remove_temporary: 'deny',
      remove_lasting: 'deny',
    },
  },
  itself,
});

/** Main comes with the app. It works like any other agent, but can't be removed. */
export const main: NewAgent = {
  id: 'main',
  file: { name: 'Main', icon: 'star' },
  instructions: `Keep my list short. Put decisions first, and leave out anything I can’t act on.

Hand work to the agent that knows it best. If nobody fits, make a temporary one. Ask me before you make one that stays.

Write like a person. One pick, one reason, no reports in chat.`,
  permissions: {
    agents: {
      on: true,
      actions: {
        see: 'allow',
        message: 'allow',
        run: 'allow',
        create_temporary: 'allow',
        create_asked: 'allow',
        create_unasked: 'ask',
        edit_instructions: 'ask',
        change_permissions: 'ask',
        remove_temporary: 'allow',
        remove_lasting: 'ask',
      },
    },
    itself,
  },
  schedule: { runs: [] },
};

const emailSteps = `Go through the new email now.
1. Call list_new_email until there is no more.
2. Read what could need the user. Skip reading obvious newsletters and receipts.
3. If an email is about a time and you have list_events, check the calendar first, and offer only times that are free.
4. Call reply_email for emails from a person that need an answer you can write. Put all replies in one call when there are several. Never agree to a time, a price or a plan the user hasn’t: ask them with ask_user instead.
5. Call archive_email once with every email that needs nothing.
6. Finish with one or two sentences: how many you went through, and what the user should read themselves.
Skip emails already waiting for the user.`;

/** What "Clear my inbox" sets up. */
export const inbox: NewAgent = {
  id: 'inbox',
  file: { name: 'Inbox', icon: 'inbox' },
  instructions: `Keep the inbox down to what needs me. Draft replies, line up the noise to archive, and put deadlines first.`,
  permissions: {
    ...newAgentPermissions(['gmail']),
  },
  schedule: {
    runs: [
      {
        id: 'nightly',
        kind: 'nightly',
        from: '22:00',
        before: '06:00',
        task: 'Sort new email and draft replies',
        steps: emailSteps,
      },
    ],
  },
};

export const runBrief = (task: string, steps?: string) =>
  [
    `Do this now: ${task}.`,
    steps ??
      'Follow your instructions. If the user should know or decide something, put it on their list. If nothing changed, add nothing. Finish with one or two sentences on what you found and what the user should know.',
  ].join('\n');

export const listBrief = `Your agents have finished. Call see_agents, then publish_list. Then stop, and say nothing more.`;

export const backBrief = (days: number) =>
  `The user is back after ${days} days away. Call see_agents, then publish_list with only what still matters today. Use the summary to say in one or two sentences what your agents did meanwhile. Then stop, and say nothing more.`;
