import type { Permissions } from '@nightwatch/shared';
import { jobs } from '@nightwatch/shared';
import type { Catalog } from './actions.ts';
import type { NewAgent } from './files.ts';

export const agentIcons = [
  ...['house', 'briefing', 'money', 'deals'],
  ...['trip', 'work', 'meals', 'people'],
];

/** A new skill changes nothing by itself. Changing one can reach every agent. */
const skills: Permissions[string] = {
  on: true,
  actions: { see: 'allow', create: 'allow', change: 'ask' },
};

const itself: Permissions[string] = {
  on: true,
  actions: {
    edit: 'allow',
    remember: 'allow',
    build: 'allow',
    more_access: 'ask',
  },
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
      unsubscribe: 'ask',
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
  web: {
    on: true,
    actions: { search: 'allow', open: 'allow', submit: 'ask' },
  },
} as const satisfies Record<string, Permissions[string]>;

/**
 * What a connection starts with. Nightwatch can't know what the tools of the
 * user's own servers do, so each of those asks.
 */
export const startFor = (id: string, catalog: Catalog): Permissions[string] =>
  id in startingAccess
    ? startingAccess[id as keyof typeof startingAccess]
    : {
        on: true,
        actions: Object.fromEntries(
          Object.keys(catalog.all()[id]?.actions ?? {}).map(name => [
            name,
            'ask' as const,
          ]),
        ),
      };

/** Where every new agent starts: it can look, and asks before it acts. */
export const newAgentPermissions = (
  accounts: string[],
  catalog: Catalog,
): Permissions => ({
  ...Object.fromEntries(accounts.map(id => [id, startFor(id, catalog)])),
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
      settings: 'deny',
      archive_temporary: 'deny',
      archive_lasting: 'deny',
    },
  },
  skills,
  itself,
});

/** Main comes with the app. It works like any other agent, but can't be archived. */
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
        settings: 'allow',
        archive_temporary: 'allow',
        archive_lasting: 'ask',
      },
    },
    skills,
    itself,
  },
  schedule: { runs: [] },
};

interface Starter {
  /** Its folder's name, when that isn't its first name. */
  id?: string;
  name: string;
  icon: string;
  instructions: string;
  task: string;
  /** The built-in skill with how it's done. */
  skill: string;
  web?: boolean;
  /** Whether it writes to people the user never emailed. Each email asks. */
  emailsNewPeople?: boolean;
}

/** What each job sets up, by its id in `jobs`. */
const starters: Record<string, Starter> = {
  inbox: {
    id: 'inbox',
    name: 'Mailroom',
    icon: 'inbox',
    instructions:
      'Keep the inbox down to what needs me. Draft replies, line up the noise to archive, and put deadlines first.',
    task: 'Sort new email and draft replies',
    skill: 'email-triage',
  },
  briefing: {
    name: 'Briefing',
    icon: 'briefing',
    instructions:
      'Get me ready for the day. For each meeting: who it’s with, what they want, and what I owe them. Leave out anything I’d know anyway.',
    task: 'Prepare the briefing for the day ahead',
    skill: 'meeting-prep',
  },
  money: {
    name: 'Money',
    icon: 'money',
    instructions:
      'Watch what I spend, from receipts and bills in my email. Tell me when something costs more than it did, renews soon, or looks unused. Never cancel anything yourself.',
    task: 'Go through new receipts and bills',
    skill: 'spending-watch',
  },
  deals: {
    name: 'Deal watch',
    icon: 'deals',
    web: true,
    instructions:
      'Watch everything on my wishlist. Tell me when something drops below my target, or hits the lowest price you’ve seen. Never buy anything.',
    task: 'Check the prices on the wishlist',
    skill: 'price-watch',
  },
  work: {
    name: 'Job hunt',
    icon: 'work',
    web: true,
    emailsNewPeople: true,
    instructions:
      'Find openings that fit me. For the good ones, write a short note I could send and say which parts of my experience to put first. Only use facts I gave you about myself.',
    task: 'Look for new openings',
    skill: 'job-search',
  },
  meals: {
    name: 'Meals',
    icon: 'meals',
    web: true,
    instructions:
      'Plan a week of dinners we’d like, with one shopping list. Use up what’s left over. Nothing twice in two weeks.',
    task: 'Plan next week’s dinners',
    skill: 'meal-planner',
  },
  house: {
    name: 'House',
    icon: 'house',
    web: true,
    instructions:
      'Look after repairs and upkeep. Find people who do the work, compare their quotes, and tell me who you’d pick. Never agree to a price or a date for me.',
    task: 'Move the jobs around the house along',
    skill: 'home-repairs',
  },
  trip: {
    name: 'Trip',
    icon: 'trip',
    web: true,
    instructions:
      'Plan my trip. Compare dates and total cost, and give me one pick with the reason. Then plan it day by day. Never book anything.',
    task: 'Work on the trip',
    skill: 'travel-planner',
  },
  customers: {
    name: 'Customers',
    icon: 'people',
    instructions:
      'Look after my customers. Answer who is waiting, check in with who has gone quiet, and write one post a week from what they ask about. Sound like me, not like marketing.',
    task: 'Find customers who are waiting or have gone quiet',
    skill: 'customer-care',
  },
};

const withSkill = (skill: string) =>
  `Call activate_skill with ${skill} first, and follow it to the end. If you don’t have that skill, follow your instructions.`;

/** The agent for a job, with what the user said about it. */
export function starterAgent(input: {
  job: string;
  details: string;
  accounts: string[];
  catalog: Catalog;
}): NewAgent {
  const { job, details, accounts, catalog } = input;
  const starter = starters[job];
  if (!starter) throw new Error(`There is no job ${job}.`);
  const { name, icon, instructions, task, skill, web, emailsNewPeople } =
    starter;
  const needed = Object.entries(
    jobs.find(({ id }) => id === job)?.accounts ?? {},
  );
  const permissions = newAgentPermissions(
    [
      // Set up before an account is connected, it still needs its access.
      ...needed
        .filter(([id, need]) => need === 'needed' || accounts.includes(id))
        .map(([id]) => id),
      ...(web ? ['web'] : []),
    ],
    catalog,
  );
  // Kept while Gmail is off, for when the user switches it on later.
  if (emailsNewPeople)
    permissions['gmail'] = {
      on: Boolean(permissions['gmail']?.on),
      actions: { ...startingAccess.gmail.actions, email_new: 'ask' },
    };
  return {
    // Its first name, whatever it's called later.
    id: starter.id ?? name.toLowerCase().replaceAll(' ', '-'),
    file: { name, icon, skills: [skill] },
    instructions: [instructions, details.trim()].filter(Boolean).join('\n\n'),
    permissions,
    schedule: { runs: [nightly(task, withSkill(skill))] },
  };
}

export const nightly = (task: string, steps?: string) => ({
  id: 'nightly',
  kind: 'nightly' as const,
  from: '22:00',
  before: '06:00',
  task,
  ...(steps ? { steps } : {}),
});

/** The system prompt has only the day, because a changing time there would undo its cache. */
export const runBrief = (
  now: number,
  task: string,
  steps: string | undefined,
  /** What it has open on the user's list. */
  open: string,
) =>
  [
    `It is ${new Date(now).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' }).replaceAll('\u202f', ' ')}.`,
    `Do this now: ${task}.`,
    steps ??
      'Follow your instructions. If the user should know or decide something, put it on their list. If nothing changed, add nothing. Finish with one or two sentences on what you found and what the user should know.',
    open &&
      `You already have these on their list. If one has changed, add it again under the same topic, which updates it. If one is done or no longer matters, call clear_item. Leave the rest.\n${open}`,
  ]
    .filter(Boolean)
    .join('\n');

export const listBrief = `Your agents have finished. Call see_agents, then publish_list. Then stop, and say nothing more.`;

export const backBrief = (days: number) =>
  `The user is back after ${days} days away. Call see_agents, then publish_list with only what still matters today. Use the summary to say in one or two sentences what your agents did meanwhile. Then stop, and say nothing more.`;
