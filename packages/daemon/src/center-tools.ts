import * as v from 'valibot';
import type { Center } from './center.ts';
import { prose, tool } from './tool.ts';

/** How an agent looks after the list, and hears what the user wants done. */
export const centerTools = (
  agentId: string,
  center: Center,
  /** Whether the user is the one who just spoke. */
  asked: () => boolean,
) => [
  tool({
    name: 'see_items',
    description:
      agentId === 'main'
        ? 'See everything open on the user’s list, from every agent, with the numbers they see.'
        : 'See what you have open on the user’s list, with the numbers they see.',
    input: v.object({}),
    run: () => center.see(agentId) || 'Nothing is open.',
  }),
  tool({
    name: 'plan_items',
    description:
      'When the user says what to do with things on their list, such as “1 send, 2 archive, rent is paid”, turn all of it into one call. They see what each reply will do and press Do. Only for what they just said. Leave out items they didn’t mention.',
    input: v.object({
      items: v.pipe(
        v.array(
          v.object({
            number: v.pipe(v.number(), v.integer(), v.minValue(1)),
            words: prose(300, 'What the user said about it, in their words'),
            does: v.pipe(
              v.picklist([
                'yes',
                'no',
                'archive',
                'later',
                'answer',
                'pass_on',
                'unclear',
              ]),
              v.description(
                'yes approves it, or says it is done or read. no turns it down or takes it off the list. later puts it off until tomorrow, for “remind me tomorrow” or “not today”. answer picks one of its answers. pass_on gives the words to the agent it came from, for anything else. unclear asks the user.',
              ),
            ),
            answer: v.optional(
              v.pipe(
                v.string(),
                v.description('For answer, exactly as see_items gives it'),
              ),
            ),
            message: v.optional(
              v.pipe(
                v.string(),
                v.minLength(1),
                v.maxLength(20_000),
                v.description(
                  'With yes, when the user wants the waiting message to say something else. The complete new message.',
                ),
              ),
            ),
            question: v.optional(
              prose(120, 'For unclear, the short question to ask them'),
            ),
          }),
        ),
        v.minLength(1),
        v.maxLength(100),
      ),
    }),
    run: ({ items }) =>
      asked()
        ? center.plan(agentId, items)
        : 'Not added: the user didn’t ask for this.',
  }),
];
