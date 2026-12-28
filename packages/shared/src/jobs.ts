import type { Account } from './protocol.ts';

/** What the first conversation offers. Written here, so it's the same every time. */
export interface Job {
  id: string;
  title: string;
  note: string;
  /** Main's answer after the user picks it. */
  intro: string;
  /** Accounts it can use, and whether it's any good without. */
  accounts: Partial<Record<Account, 'needed' | 'optional'>>;
  connectTitle?: string;
  connectNote?: string;
  /** What only the user knows. */
  question?: { ask: string; example: string };
}

export const jobs: Job[] = [
  {
    id: 'inbox',
    title: 'Clear my inbox',
    note: 'Drafts replies, clears the noise',
    intro:
      'Good place to start. I need to see your Gmail for that. Your calendar is optional, and lets drafts offer times you’re free.',
    accounts: { gmail: 'needed', calendar: 'optional' },
    connectTitle: 'Connect Gmail to start',
    connectNote: 'Your calendar is optional',
  },
  {
    id: 'briefing',
    title: 'Brief me each morning',
    note: 'Meetings, people, what they want',
    intro:
      'It’ll be ready before your day starts. I need to see your calendar for that. Your Gmail is optional, and tells me what people last wrote to you.',
    accounts: { calendar: 'needed', gmail: 'optional' },
    connectTitle: 'Connect your calendar to start',
    connectNote: 'Your Gmail is optional',
  },
  {
    id: 'money',
    title: 'Watch my spending',
    note: 'What went over, what to cancel',
    intro:
      'I’ll work from the receipts and bills in your Gmail. I can’t see your bank, so anything without a receipt won’t show up.',
    accounts: { gmail: 'needed' },
    connectTitle: 'Connect Gmail to start',
  },
  {
    id: 'deals',
    title: 'Catch price drops',
    note: 'Tracks your wishlist',
    intro:
      'I’ll look at the shops while you’re away, and only speak up when a price is worth it. There’s nothing to connect.',
    accounts: {},
    question: {
      ask: 'What’s on your wishlist?',
      example: 'A two-person tent under $250, and running shoes in size 9',
    },
  },
  {
    id: 'work',
    title: 'Find me a job',
    note: 'Job hunting, tailored resumes, outreach, interview prep',
    intro:
      'I’ll find openings, draft what you’d send, and ask before anything goes out. Your Gmail is optional, and lets me write to people.',
    accounts: { gmail: 'optional' },
    connectTitle: 'Connect Gmail if you like',
    question: {
      ask: 'What are you looking for, and what have you done before?',
      example:
        'Senior product designer, remote or Oakland. Eight years, the last three at a payments company.',
    },
  },
  {
    id: 'meals',
    title: 'Plan my meals',
    note: 'Dinners and one shopping list',
    intro:
      'I’ll plan a week of dinners with one shopping list. Your calendar is optional, and shows me which nights you’re out.',
    accounts: { calendar: 'optional' },
    connectTitle: 'Connect your calendar if you like',
    question: {
      ask: 'Who’s eating, and what do you like or avoid?',
      example: 'Two adults and a six-year-old. No nuts. Quick on weeknights.',
    },
  },
  {
    id: 'house',
    title: 'Look after the house',
    note: 'Contractors and quotes',
    intro:
      'I’ll find people who do the work and line up their quotes. Your Gmail is optional, and lets me write to them once you say yes.',
    accounts: { gmail: 'optional' },
    connectTitle: 'Connect Gmail if you like',
    question: {
      ask: 'What needs doing, and where do you live?',
      example: 'A new fence, about 60 feet, in Oakland. Under $6,000.',
    },
  },
  {
    id: 'trip',
    title: 'Plan a trip',
    note: 'Flights, stays, day by day',
    intro:
      'I’ll compare dates, flights and places to stay, then plan it day by day. Your calendar is optional, and shows me when you’re free.',
    accounts: { calendar: 'optional' },
    connectTitle: 'Connect your calendar if you like',
    question: {
      ask: 'Where to, when, and for about how much?',
      example: 'Lisbon for a week in May, two people, under $2,000',
    },
  },
  {
    id: 'customers',
    title: 'Keep up with customers',
    note: 'Check-ins and posts to approve',
    intro:
      'I’ll spot customers who are waiting or have gone quiet, and write the check-in for you. Posts come to you as text to copy. I need your Gmail for that.',
    accounts: { gmail: 'needed' },
    connectTitle: 'Connect Gmail to start',
    question: {
      ask: 'What do you sell, and who to?',
      example: 'Scheduling software for small clinics',
    },
  },
];
