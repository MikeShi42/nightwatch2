import * as v from 'valibot';
import type { FormField, HeldAction } from '@nightwatch/shared';
import { filedOnList, type Filed, type FileRequest } from './filed.ts';
import { prose, tool, type AnyTool } from './tool.ts';

const item = {
  title: prose(
    50,
    'The fact or the decision. Write a day as its date, because the user may read this later. Example: Passport expires March 4',
  ),
  reason: prose(160, 'One short line on why now. Example: $84'),
  topic: v.pipe(
    v.string(),
    v.minLength(1),
    v.maxLength(200),
    v.toLowerCase(),
    v.description(
      'A short name for the subject, such as electric-bill. Use the same one again to update it.',
    ),
  ),
};
const important = v.optional(
  v.pipe(
    v.boolean(),
    v.description(
      'True when it needs nothing from them, but they would regret missing it',
    ),
  ),
);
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

const fieldTypes = {
  text: 'text',
  number: 'number',
  date: 'date',
  yes_or_no: 'yes-no',
  choice: 'choice',
  choices: 'choices',
} as const;
const fieldInput = v.object({
  label: prose(60, 'What to fill in. Example: Budget in dollars'),
  type: v.pipe(
    v.picklist(Object.keys(fieldTypes) as (keyof typeof fieldTypes)[]),
    v.description('choice picks one, and choices picks any number'),
  ),
  choices: v.optional(
    v.pipe(
      v.array(prose(60, 'A choice')),
      v.minLength(1),
      v.maxLength(50),
      v.description('Only for choice and choices'),
    ),
  ),
  optional: v.optional(v.boolean()),
});

/** Gives the field, or what the agent has to change. */
function fieldFrom(
  { label, type, choices, optional }: v.InferOutput<typeof fieldInput>,
  at: number,
): FormField | string {
  const field = { name: `field${at + 1}`, label, required: !optional };
  const kind = fieldTypes[type];
  if (kind !== 'choice' && kind !== 'choices') return { ...field, type: kind };
  if (!choices) return `Not added: “${label}” needs choices.`;
  return { ...field, type: kind, choices: [...new Set(choices)] };
}

/** Small models have answered their own questions without this. */
const unanswered = 'The user hasn’t answered yet, so don’t pick for them.';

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
            v.object({
              name: prose(40, 'What the fact is about. Example: Amount'),
              value: prose(100, 'The fact itself. Example: $84'),
            }),
          ),
          v.maxLength(50),
          v.description(
            'A few short ones, up to 8. For a comparison or research, use show_page instead. It puts the page on their list.',
          ),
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
          v.maxLength(100),
          v.description(
            'Ids of the emails it is about. The user can then read them and archive them with one press.',
          ),
        ),
      ),
      offer: v.optional(
        v.pipe(
          v.object({
            label: prose(30, 'The button, starting with a verb'),
            does: prose(
              140,
              'What you will do and what the user gets, as the end of “I will …”',
            ),
          }),
          v.description(
            'Work you start when they press it. Only what you can finish with the tools you have, or hand to another agent that can. Never offer to check something you have no way to look at.',
          ),
        ),
      ),
      important,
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
      'Put a question on the user’s list. Give answers, 2 to 6 to pick from, or fields to ask for several things at once. Never both. Their answer reaches you later, so carry on with other work. Never ask for a password or a card number.',
    input: v.object({
      ...item,
      answers: v.optional(
        v.pipe(
          v.array(
            v.object({
              name: prose(50, 'The answer'),
              detail: v.optional(prose(60, 'One fact that sets it apart')),
              value: v.optional(prose(20, 'Such as a price')),
            }),
          ),
          v.minLength(2),
          v.maxLength(50),
        ),
      ),
      fields: v.optional(
        v.pipe(
          v.array(fieldInput),
          v.minLength(1),
          v.maxLength(20),
          v.description(
            'What to fill in, in one go. Only what you can’t work out or look up yourself.',
          ),
        ),
      ),
      button: v.optional(
        prose(30, 'What happens to the picked one. Example: Accept by email'),
      ),
      other_button: v.optional(
        prose(
          30,
          'Another thing to do with it. Example: Ask for a better price',
        ),
      ),
      until,
    }),
    run({ answers, fields, button, other_button: other, until: day, ...rest }) {
      const asked = (request: FileRequest) => {
        const result = filed.file(request);
        return result.startsWith(filedOnList)
          ? result.replace(filedOnList, `${filedOnList} ${unanswered}`)
          : result;
      };
      if (fields && !answers) {
        const made = fields.map(fieldFrom);
        const wrong = made.find(field => typeof field === 'string');
        if (wrong) return wrong;
        return asked({
          ...rest,
          agentId,
          component: 'form',
          form: { fields: made.filter(field => typeof field !== 'string') },
          button: button ?? 'Send',
          expiresAt: endOf(day),
        });
      }
      if (!answers || fields)
        return 'Not added: give either answers to pick from, or fields to fill in.';
      const choice =
        button ?? answers.some(({ detail, value }) => detail ?? value);
      return asked({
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
    name: 'remind_user',
    description:
      'Put something the user has to do themselves on their list, such as paying a bill. It stays until they mark it done.',
    input: v.object(item),
    run: request => filed.file({ ...request, agentId, component: 'reminder' }),
  }),
  tool({
    name: 'report_problem',
    description:
      'Tell the user something is broken and needs them. Clear it with clear_item once it works again.',
    input: v.object({
      ...item,
      fix: v.optional(
        prose(30, 'What you do if they press it. Example: Try again'),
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
      'Take something of yours off the user’s list, because it’s fixed, done or no longer matters. They see what you cleared and why.',
    input: v.object({
      topic: item.topic,
      why: prose(
        100,
        'How you know it can go, as a short sentence to the user. Example: You replied to them yesterday',
      ),
    }),
    run: ({ topic, why }) => filed.clear(agentId, topic, why),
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
      title: prose(
        60,
        'The offer as a question. Example: Want an agent to plan dinners?',
      ),
      reason: prose(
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
    message: prose(
      100,
      'The one message the user is most likely to send after reading your reply, in their words and ready to send. Be specific: name the thing you found. If your reply asks something, answer it the likeliest way. Example: Okay, look into the 9:40 Alaska flight',
    ),
    ideas: v.optional(
      v.pipe(
        v.array(prose(40, 'In the user’s words. Example: Draft the email')),
        v.maxLength(10),
        v.description(
          'Up to three other clear next steps, shown as buttons under your reply. Leave out if there are none. Don’t repeat the message.',
        ),
      ),
    ),
  }),
  run: () => 'It will be shown with your reply. Now write the reply.',
});
