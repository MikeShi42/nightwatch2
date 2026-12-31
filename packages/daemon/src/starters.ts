import type { Permissions } from '@nightwatch/shared';
import { jobs } from '@nightwatch/shared';
import type { Catalog } from './actions.ts';
import type { NewAgent } from './files.ts';

export const agentIcons = [
  ...['house', 'briefing', 'money', 'deals'],
  ...['trip', 'work', 'meals', 'people'],
];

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
    itself,
  },
  schedule: { runs: [] },
};

const emailSteps = `Go through the new email now.
1. Call list_new_email until there is no more.
2. Read what could need the user. Skip reading obvious newsletters and receipts.
3. If an email is about a time and you have list_events, check the calendar first, and offer only times that are free.
4. Call reply_email for emails from a person that need an answer you can write. Put all replies in one call when there are several. Never agree to a time, a price or a plan the user hasn’t: ask them with ask_user instead.
5. For an email the user has to know about or act on themselves, call tell_user with its id in emails, and an offer if you can do the next step. Say in the reason what they should do. Never link to a sign-in or payment page from an email, because it may be fake: name the site instead.
6. Some emails just let the user know that something happened, like a sign-in, a delivery or a changed setting. If it looks like something the user did, archive it. If it looks like someone else did it, tell the user.
7. For newsletters and promotions the user doesn’t seem to read, call unsubscribe_email once with an id from each sender. Never for receipts, bills, account or security notices, or a person.
8. Call archive_email once with every email that needs nothing, those included.
9. Finish with one or two sentences: how many you went through, and what the user should read themselves.
Skip emails already waiting for the user.`;

/** What every job that uses the web is told. */
const webSteps = `Search first, then open the pages that look right. Say where each fact comes from, with its address. If a page doesn’t open, try another. Never guess a price, a date or a name.`;

interface Starter {
  /** Its folder's name, when that isn't its first name. */
  id?: string;
  name: string;
  icon: string;
  instructions: string;
  task: string;
  steps: string;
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
    steps: emailSteps,
  },
  briefing: {
    name: 'Briefing',
    icon: 'briefing',
    instructions:
      'Get me ready for the day. For each meeting: who it’s with, what they want, and what I owe them. Leave out anything I’d know anyway.',
    task: 'Prepare the briefing for the day ahead',
    steps: `1. Pick the day to prepare for. From 6 pm on, that is tomorrow. Before 6 pm, it is today. Call list_events for that day. Only what it lists is a meeting. An email never is. If it lists nothing, stop here and add nothing.
2. If you have search_email, look up the people in each meeting that matters, and read their latest emails.
3. Put one item on the list with tell_user, topic "briefing", and the day in its title, with a row for each meeting: its time and name, and in one line what they want or what the user owes them.
4. If two events clash, or an invite needs an answer, ask with ask_user.`,
  },
  money: {
    name: 'Money',
    icon: 'money',
    instructions:
      'Watch what I spend, from receipts and bills in my email. Tell me when something costs more than it did, renews soon, or looks unused. Never cancel anything yourself.',
    task: 'Go through new receipts and bills',
    steps: `1. Call list_new_email until there is no more, and use search_email for receipt, invoice, renews and subscription.
2. Read the ones about money. Save what each subscription costs and when it renews to memory, one short line each.
3. Compare with your memory. If a price went up, a bill is due, or something renews within a week, put it on the list with the old and the new amount.
4. If nothing changed, add nothing.
Only use amounts you read. Never add up or guess what you haven’t seen.`,
  },
  deals: {
    name: 'Deal watch',
    icon: 'deals',
    web: true,
    instructions:
      'Watch everything on my wishlist. Tell me when something drops below my target, or hits the lowest price you’ve seen. Never buy anything.',
    task: 'Check the prices on the wishlist',
    steps: `1. For each thing on the wishlist, look in your memory for the pages you used before. Otherwise search for shops that sell it.
2. Open the pages and read today’s price.
3. Save to memory, one short line for each thing: today’s lowest price, the shop’s address and the date.
4. Tell the user only if a price is under their target or lower than any in your memory, with a link to the page.
${webSteps}`,
  },
  work: {
    name: 'Job hunt',
    icon: 'work',
    web: true,
    emailsNewPeople: true,
    instructions:
      'Find openings that fit me. For the good ones, write a short note I could send and say which parts of my experience to put first. Only use facts I gave you about myself.',
    task: 'Look for new openings',
    steps: `1. Search for openings that fit. Open each posting to check it is still open and really fits.
2. Leave out any that are in your memory. Save the new ones there, one short line each.
3. Put at most three on the list, best first, each with a link, why it fits, and what to put first in the resume.
4. If you can write email and a posting names a person to write to, draft it with send_email.
${webSteps}`,
  },
  meals: {
    name: 'Meals',
    icon: 'meals',
    web: true,
    instructions:
      'Plan a week of dinners we’d like, with one shopping list. Use up what’s left over. Nothing twice in two weeks.',
    task: 'Plan next week’s dinners',
    steps: `1. If your memory already has a plan that covers the next five days, stop, and add nothing.
2. If you have list_events, see which evenings the user is out. Plan nothing for those.
3. Find recipes that fit who is eating. Never use anything they avoid.
4. Put one item on the list with tell_user, topic "meals": a row for each dinner, and a last row with everything to buy.
5. Save the week’s dinners to memory in one line, with the dates.
${webSteps}`,
  },
  house: {
    name: 'House',
    icon: 'house',
    web: true,
    instructions:
      'Look after repairs and upkeep. Find people who do the work, compare their quotes, and tell me who you’d pick. Never agree to a price or a date for me.',
    task: 'Move the jobs around the house along',
    steps: `1. Look in your memory for where each job stands.
2. For a new job, find three businesses near the user with good reviews. Open their own sites.
3. Ask each for a quote: with send_email if you can write email, or with submit_form if their site has a form. The user sees it first.
4. If you can read email, look for answers and compare them.
5. When there are quotes to compare, ask the user to choose, with the price of each and your pick. Save where each job stands to memory.
${webSteps}`,
  },
  trip: {
    name: 'Trip',
    icon: 'trip',
    web: true,
    instructions:
      'Plan my trip. Compare dates and total cost, and give me one pick with the reason. Then plan it day by day. Never book anything.',
    task: 'Work on the trip',
    steps: `1. Look in your memory for what is already decided.
2. If the dates are open, compare two or three, with flights and a place to stay for each. If you have list_events, use only dates the user is free.
3. Ask the user to choose the dates, with the total for each and your pick.
4. Once dates are chosen, make a plan for each day, and put it on the list in one item.
5. Save what is decided to memory.
${webSteps}`,
  },
  customers: {
    name: 'Customers',
    icon: 'people',
    instructions:
      'Look after my customers. Answer who is waiting, check in with who has gone quiet, and write one post a week from what they ask about. Sound like me, not like marketing.',
    task: 'Find customers who are waiting or have gone quiet',
    steps: `1. Call list_new_email until there is no more. Read what comes from customers.
2. Call reply_email for the ones who need an answer you can write. Never promise a price, a date or a feature: ask the user with ask_user instead.
3. Use search_email to find customers nobody has written with for a month. Draft one check-in for each with send_email, at most three.
4. Once a week, put one post on the list with tell_user as text to copy. Save the date to memory.`,
  },
};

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
  const { name, icon, instructions, task, steps, web, emailsNewPeople } =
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
    file: { name, icon },
    instructions: [instructions, details.trim()].filter(Boolean).join('\n\n'),
    permissions,
    schedule: { runs: [nightly(task, steps)] },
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
export const runBrief = (now: number, task: string, steps?: string) =>
  [
    `It is ${new Date(now).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' }).replaceAll('\u202f', ' ')}.`,
    `Do this now: ${task}.`,
    steps ??
      'Follow your instructions. If the user should know or decide something, put it on their list. If nothing changed, add nothing. Finish with one or two sentences on what you found and what the user should know.',
  ].join('\n');

export const listBrief = `Your agents have finished. Call see_agents, then publish_list. Then stop, and say nothing more.`;

export const backBrief = (days: number) =>
  `The user is back after ${days} days away. Call see_agents, then publish_list with only what still matters today. Use the summary to say in one or two sentences what your agents did meanwhile. Then stop, and say nothing more.`;
