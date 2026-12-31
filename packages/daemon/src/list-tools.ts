import * as v from 'valibot';
import type { HeldAction } from '@nightwatch/shared';
import type { Filed } from './filed.ts';
import { clip, tool, type AnyTool } from './tool.ts';

const short = (most: number, about: string) =>
  v.pipe(
    v.string(),
    v.minLength(1),
    v.transform(text => clip(text.trim(), most)),
    v.description(about),
  );
const item = {
  title: short(
    80,
    'The fact or the decision, in under 50 characters. Example: Electric bill is due Friday',
  ),
  reason: short(160, 'One short line on why now. Example: $84'),
  topic: v.pipe(
    v.string(),
    v.minLength(1),
    v.maxLength(80),
    v.toLowerCase(),
    v.description(
      'A short name for the subject, such as electric-bill. Use the same one again to update it.',
    ),
  ),
};
const until = v.optional(
  v.pipe(
    v.string(),
    v.isoDate(),
    v.description('The last day it matters, as YYYY-MM-DD'),
  ),
);
const endOf = (day: string | undefined) => {
  if (!day) return undefined;
  const end = new Date(`${day}T00:00`);
  end.setDate(end.getDate() + 1);
  return end.getTime();
};

/** How an agent puts something in front of the user. */
export const listTools = (
  agentId: string,
  filed: Filed,
  /** Looks up the emails an item is about. */
  look: (ids: string[]) => Promise<NonNullable<HeldAction['emails']>>,
): AnyTool[] => [
  tool({
    name: 'tell_user',
    description:
      'Put one thing the user should know on their list, with something they can do about it. Only if it matters to them now. Never for “nothing new”.',
    input: v.object({
      ...item,
      facts: v.optional(
        v.pipe(
          v.array(
            v.object({ name: short(40, 'What'), value: short(60, 'How much') }),
          ),
          v.maxLength(8),
        ),
      ),
      link: v.optional(
        v.object({
          label: v.pipe(
            v.string(),
            v.trim(),
            v.minLength(1),
            v.description('A short action label, such as: Open the listing'),
          ),
          url: v.pipe(v.string(), v.url(), v.startsWith('https://')),
        }),
      ),
      emails: v.optional(
        v.pipe(
          v.array(v.string()),
          v.maxLength(10),
          v.description(
            'Ids of the emails it is about. The user can then read them and archive them with one press.',
          ),
        ),
      ),
      offer: v.optional(
        v.pipe(
          v.object({
            label: v.pipe(
              v.string(),
              v.minLength(1),
              v.maxLength(30),
              v.description('The button, starting with a verb'),
            ),
            does: v.pipe(
              v.string(),
              v.minLength(1),
              v.maxLength(140),
              v.description(
                'What you will do and what the user gets, as the end of “I will …”',
              ),
            ),
          }),
          v.description(
            'Work you start when they press it. Only what you can finish with the tools you have, or hand to another agent that can. Never offer to check something you have no way to look at.',
          ),
        ),
      ),
      until,
    }),
    async run({ facts, link, offer, emails: ids, until: day, ...rest }) {
      if (!ids?.length && !link && !offer && !facts?.length)
        return 'Not added: the user could do nothing about it. Call it again with emails, a link, or an offer you can carry out. If there is none, leave it out.';
      const emails = ids?.length ? await look([...new Set(ids)]) : [];
      return filed.file({
        ...rest,
        agentId,
        component: 'update',
        ...(emails.length ? { emails } : {}),
        ...(facts?.length ? { rows: facts } : {}),
        ...(link ? { link } : {}),
        ...(offer ? { other: offer.label, does: offer.does } : {}),
        expiresAt: endOf(day),
      });
    },
  }),
  tool({
    name: 'ask_user',
    description:
      'Put a question on the user’s list, with 2 to 6 answers to pick from. Their answer reaches you later, so carry on with other work.',
    input: v.object({
      ...item,
      answers: v.pipe(
        v.array(
          v.object({
            name: short(50, 'The answer'),
            detail: v.optional(short(60, 'One fact that sets it apart')),
            value: v.optional(short(20, 'Such as a price')),
          }),
        ),
        v.minLength(2),
        v.maxLength(6),
      ),
      button: v.optional(
        short(30, 'What happens to the picked one. Example: Accept by email'),
      ),
      other_button: v.optional(
        short(
          30,
          'Another thing to do with it. Example: Ask for a better price',
        ),
      ),
      until,
    }),
    run({ answers, button, other_button: other, until: day, ...rest }) {
      const choice =
        button ?? answers.some(({ detail, value }) => detail ?? value);
      return filed.file({
        ...rest,
        agentId,
        component: choice ? 'choice' : 'question',
        options: answers,
        button: choice ? (button ?? 'Choose this') : undefined,
        ...(choice && other ? { other } : {}),
        expiresAt: endOf(day),
      });
    },
  }),
  tool({
    name: 'report_problem',
    description:
      'Tell the user something is broken and needs them. Clear it with clear_item once it works again.',
    input: v.object({
      ...item,
      fix: v.optional(
        short(30, 'What you do if they press it. Example: Try again'),
      ),
    }),
    run: ({ fix, ...rest }) =>
      filed.file({
        ...rest,
        agentId,
        component: 'problem',
        button: fix ?? 'Try again',
      }),
  }),
  tool({
    name: 'clear_item',
    description:
      'Take something of yours off the user’s list, because it’s fixed or no longer matters.',
    input: v.object({ topic: item.topic }),
    run: ({ topic }) => filed.clear(agentId, topic),
  }),
];

/** Main alone suggests things, so ideas come from one place. */
export const suggestTool = (agentId: string, filed: Filed) =>
  tool({
    name: 'suggest',
    description:
      'Offer to set something up, when the user keeps asking for the same thing. Rarely. Never to fill space.',
    input: v.object({
      ...item,
      title: short(
        60,
        'The offer as a question. Example: Want an agent to plan dinners?',
      ),
      reason: short(
        200,
        'What you noticed and what it would do, in one or two sentences',
      ),
    }),
    run: request => filed.suggest({ ...request, agentId }),
  });

export const nextStepsTool = tool({
  name: 'offer_next_steps',
  description:
    'Suggest what the user could say next. The message waits in their message box, where they can accept it. Call it once, just before your final reply to them.',
  input: v.object({
    message: v.pipe(
      v.string(),
      v.trim(),
      v.minLength(1),
      v.maxLength(200),
      v.description(
        'The one message the user is most likely to send after reading your reply, in their words and ready to send. Under 100 characters. Be specific: name the thing you found. If your reply asks something, answer it the likeliest way. Example: Okay, look into the 9:40 Alaska flight',
      ),
    ),
    ideas: v.optional(
      v.pipe(
        v.array(short(40, 'In the user’s words. Example: Draft the email')),
        v.maxLength(3),
        v.description(
          'Other clear next steps, shown as buttons under your reply. Leave out if there are none. Don’t repeat the message.',
        ),
      ),
    ),
  }),
  run: () => 'It will be shown with your reply. Now write the reply.',
});
