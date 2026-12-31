import {
  componentName,
  library,
  MadeInputSchema,
  plural,
  toolName,
  type Block,
  type MadeInput,
} from '@nightwatch/shared';
import { randomUUID } from 'node:crypto';
import * as v from 'valibot';
import { cut, prose, tool, type AnyTool } from '../tool.ts';
import type { ToolContext } from '../tools.ts';
import type { StoredPage } from './pages.ts';
import { isAppDrawn, isReady, readySource, tryPage } from './render.ts';
import { resultInWords, runScript, scriptError } from './scripts.ts';
import { declared, inWords, misfit, undeclared } from './shapes.ts';

const code = (about: string) =>
  v.pipe(v.string(), v.minLength(1), v.maxLength(40_000), v.description(about));

const HOW_TO_CODE =
  'JavaScript. Call your other tools with `await tools.name({...})`, which gives you their text. End with `return`. No network, files or imports.';
const READY = Object.keys(library).join(', ');
const inputs = (whose: string) =>
  v.optional(
    v.pipe(
      v.array(MadeInputSchema),
      v.description(`Everything ${whose} takes. Calls are checked against it.`),
    ),
    [],
  );

/** Whether a model wrote its list of parts out as text. */
const isJson = (text: string) => {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null;
  } catch {
    return false;
  }
};

/** The exact shape of each ready component, then the agent's own by name. */
const PartSchema = v.union([
  v.pipe(
    v.string(),
    v.description(
      'Markdown, for words, lists and tables. Link a fact to its source right where you state it, as in [Cathay’s fares](https://…). Only https links open.',
    ),
  ),
  ...Object.entries(library).map(([name, params]) =>
    v.object({ component: v.literal(name), params }),
  ),
  v.object({
    component: v.pipe(
      v.string(),
      v.description('One you made with build_component'),
    ),
    params: v.record(v.string(), v.unknown()),
  }),
]);

/** What a thing takes has to be clear, and its example has to show it. */
const badExample = (thing: {
  inputs: MadeInput[];
  example: Record<string, unknown>;
}): string | null => {
  const vague = undeclared(thing.inputs);
  if (vague) return vague;
  const wrong = misfit(declared(thing.inputs), thing.example);
  return wrong && `The example doesn’t fit: ${wrong}`;
};

/** An agent's own tools, ready to call like any other. */
export const savedTools = (
  { agentId, made }: ToolContext,
  others: () => AnyTool[],
): AnyTool[] =>
  made.names(agentId, 'tool').flatMap(name => {
    const thing = made.get(agentId, 'tool', name);
    if (!thing || !toolName.test(name)) return [];
    return [
      {
        name,
        description: `${thing.title}. ${thing.about} You built this tool.`,
        input: declared(thing.inputs),
        async run({ data }: { data: unknown }) {
          const result = await runScript(thing.code, others(), { input: data });
          const error = scriptError(result);
          made.used(agentId, 'tool', name, error);
          if (error)
            throw new Error(
              `${error} Look at it with see_built, then save a fixed version with build_tool.`,
            );
          return resultInWords(result);
        },
      } as unknown as AnyTool,
    ];
  });

/** How agents extend themselves: data, tools, components and pages. */
export function buildTools(
  context: ToolContext,
  others: () => AnyTool[],
): AnyTool[] {
  const { agentId, made, data, store, filed, now, changed } = context;
  const own = (name: string) => made.get(agentId, 'component', name);

  /**
   * What is wrong with one part before it is drawn. The last shape in
   * PartSchema lets any name through, so the ready ones are checked here too,
   * where the answer can say what is wrong with that very part.
   */
  const wrongWith = (part: Block): string | null => {
    if (typeof part === 'string')
      return isJson(part)
        ? 'This is JSON in a text. Pass parts as a list, not as text.'
        : null;
    const { component, params } = part;
    if (isReady(component)) return misfit(library[component], params);
    const thing = own(component);
    if (thing) return misfit(declared(thing.inputs), params);
    const names = [
      ...Object.keys(library),
      ...made.names(agentId, 'component'),
    ];
    return `There is no component ${component}. Write words and tables as Markdown, or use: ${names.join(', ')}.`;
  };
  const naming = (part: Block | undefined, at: number) =>
    `Part ${at + 1}${part && typeof part !== 'string' ? `, ${part.component}` : ''}`;

  /** The code of every component of its own that these use. */
  const sources = (blocks: Block[]) =>
    Object.fromEntries(
      blocks.flatMap(block => {
        const thing = typeof block !== 'string' && own(block.component);
        return thing ? [[block.component, thing.code]] : [];
      }),
    );
  const mine = made.names(agentId, 'component').flatMap(name => {
    const thing = own(name);
    return thing ? [`${name} ${inWords(declared(thing.inputs))}`] : [];
  });

  return [
    tool({
      name: 'use_database',
      description:
        'Your own small SQLite database, for facts to count or compare over time, such as prices or spending. One statement a call.',
      input: v.object({
        sql: code('Use ? for values'),
        values: v.optional(
          v.array(v.union([v.string(), v.number(), v.null()])),
          [],
        ),
      }),
      run: ({ sql, values }) => data.query(agentId, sql, values),
    }),
    tool({
      name: 'run_code',
      description: `Work something out with code: sums, dates, sorting, or calling a tool many times. ${HOW_TO_CODE}`,
      input: v.object({ code: code(HOW_TO_CODE) }),
      async run({ code: script }) {
        const result = await runScript(script, others());
        const error = scriptError(result);
        if (error) throw new Error(error);
        return resultInWords(result);
      },
    }),
    tool({
      name: 'build_tool',
      description:
        'Save code you will need again as a tool of your own, or replace one with a better version. It is tried with your example first and only saved if that works.',
      input: v.object({
        name: v.pipe(
          v.string(),
          v.regex(toolName, 'Use lower case and _, such as price_history.'),
        ),
        title: prose(60, 'What the user sees. Example: Price history lookup'),
        about: prose(500, 'What it does and when to use it'),
        inputs: inputs('the tool'),
        code: code(`${HOW_TO_CODE} What it is given is in \`input\`.`),
        example: v.pipe(
          v.optional(v.record(v.string(), v.unknown()), {}),
          v.description('Real input to try it with'),
        ),
      }),
      async run({ name, ...thing }) {
        if (
          others().some(each => each.name === name) ||
          builders.includes(name)
        )
          return `${name} is taken. Pick another name.`;
        const wrong = badExample(thing);
        if (wrong) return `Not saved. ${wrong}`;
        const result = await runScript(thing.code, others(), {
          input: thing.example,
        });
        const error = scriptError(result);
        if (error) return `Not saved. It failed with your example: ${error}`;
        made.save(agentId, 'tool', name, thing);
        changed();
        return `Saved. You can call ${name} from your next step. With your example it gave:\n${cut(resultInWords(result), 6000, 'The rest was checked too.')}`;
      },
    }),
    tool({
      name: 'build_component',
      description: `Write a React component for your pages, when Markdown and the ready ones don’t fit or the user wants another look. Use see_built with a ready one’s name to copy its code and change it. Ready ones: ${READY}.`,
      input: v.object({
        name: v.pipe(
          v.string(),
          v.regex(componentName, 'Use a name such as SpendingBars.'),
        ),
        about: prose(500, 'What it shows and when to use it'),
        inputs: inputs('the component'),
        code: code(
          'One function with the same name, written in JSX. Style it with inline styles. The ready components and React’s hooks are there without imports.',
        ),
        example: v.pipe(
          v.record(v.string(), v.unknown()),
          v.description('Parameters to try it with'),
        ),
      }),
      async run({ name, ...thing }) {
        if (isReady(name) || isAppDrawn(name))
          return `${name} belongs to the app. Pick another name, such as My${name}.`;
        const wrong = badExample(thing);
        if (wrong) return `Not saved. ${wrong}`;
        const tried = await tryPage(
          [{ component: name, params: thing.example }],
          { [name]: thing.code },
        );
        if ('error' in tried)
          return `Not saved. It failed with your example: ${tried.error}`;
        made.save(agentId, 'component', name, {
          ...thing,
          title: name,
        });
        changed();
        return `Saved. Use it in show_page. With your example it reads:\n${cut(tried.text, 6000, 'The rest was checked too.')}`;
      },
    }),
    tool({
      name: 'show_page',
      description: `Show the user a report, plan or comparison as a page, in Markdown, with components for numbers and charts. Use it when a few lines won’t do. Finish checking your facts first, then call it once for each report, because every call shows the user another page. To correct or update a page you already showed, call it again with replaces, and they see only the new version.${mine.length ? ` You also built: ${mine.join('; ')}.` : ''}`,
      input: v.object({
        name: prose(50, 'What it is. Example: December report'),
        headline: prose(
          80,
          'The one thing to know. Example: You’re $96 ahead so far',
        ),
        summary: v.optional(prose(300, 'One or two sentences below it')),
        parts: v.pipe(v.array(PartSchema), v.minLength(1), v.maxLength(100)),
        buttons: v.pipe(
          v.optional(
            v.pipe(v.array(prose(40, 'A button')), v.maxLength(10)),
            [],
          ),
          v.description(
            'Up to three things you can do next if they press it. Example: Raise dining to $450',
          ),
        ),
        links: v.optional(
          v.pipe(
            v.array(
              v.object({
                label: prose(40, 'Such as: Open the listing'),
                url: v.pipe(v.string(), v.url(), v.startsWith('https://')),
              }),
            ),
            v.maxLength(50),
            v.description(
              'A small menu below the page, for the few things they would open next, such as a listing. Sources belong in the text instead',
            ),
          ),
          [],
        ),
        from: v.optional(
          prose(120, 'What it is based on. Example: 3 months of receipts'),
        ),
        replaces: v.optional(
          v.pipe(
            v.string(),
            v.description(
              'Only to correct or update a page you already showed: its id, which show_page gave you after “page:”. This page takes its place in the chat and on their list, so write it in full, as if it were the first, and don’t mention the old one. Leave out for a new report, such as one on another subject or for another week',
            ),
          ),
        ),
        on_list: v.pipe(
          v.optional(v.boolean(), false),
          v.description(
            'Also put it on their list, when they didn’t just ask for it',
          ),
        ),
      }),
      async run({
        name,
        headline,
        on_list: onList,
        parts,
        replaces,
        summary = '',
        from = '',
        ...rest
      }) {
        const replacedId = replaces?.trim().replace(/^page:/, '');
        const old = replacedId ? store.latestPage(replacedId) : undefined;
        if (replacedId && old?.agentId !== agentId)
          return `Not shown. You have no page ${replacedId}. Set replaces to the id show_page gave you after “page:”, or leave it out if this is a new report.`;
        const wrong = parts.flatMap((part, at) => {
          const problem = wrongWith(part);
          return problem ? [`${naming(part, at)}: ${problem}`] : [];
        });
        if (wrong.length) return `Not shown. ${wrong.join('\n')}`;
        const tried = await tryPage(parts, sources(parts));
        if ('error' in tried) {
          const { error, part } = tried;
          return `Not shown. ${part === undefined ? '' : `${naming(parts[part], part)}: `}${error}`;
        }
        const page: StoredPage = {
          ...rest,
          summary,
          from,
          id: randomUUID(),
          agentId,
          name,
          title: headline,
          blocks: parts,
          text: tried.text,
          looks: Object.fromEntries(
            parts.flatMap(part => {
              if (typeof part === 'string') return [];
              const { component } = part;
              const version =
                !isReady(component) &&
                made.current(agentId, 'component', component);
              return version ? [[component, version.id]] : [];
            }),
          ),
          createdAt: now(),
        };
        store.savePage(page);
        for (const component of Object.keys(page.looks))
          made.used(agentId, 'component', component);
        // Its place on the list is kept, even under a new name.
        const place = old && store.heldWithPage(old.id).at(-1);
        const listed =
          (onList || place?.status === 'pending') && agentId !== 'main'
            ? filed.file({
                agentId,
                component: 'page',
                topic:
                  place?.topic ??
                  `page-${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`,
                title: name,
                reason: headline,
                pageId: page.id,
              })
            : '';
        if (old) store.replacePage(old, page);
        return [
          old
            ? 'The user now sees this instead of the earlier page.'
            : 'The user can see it now.',
          listed,
          'If you have to correct it, call show_page with replaces set to this id, so they don’t get two.',
          `page:${page.id}`,
        ]
          .filter(Boolean)
          .join(' ');
      },
    }),
    tool({
      name: 'see_built',
      description:
        'See your tools, components and database tables, with uses and errors. With a name, see its code.',
      input: v.object({ name: v.optional(v.string()) }),
      async run({ name }) {
        if (name && isReady(name)) return readySource(name);
        const all = made.all(agentId);
        if (name) {
          const thing = all.find(each => each.name === name);
          if (!thing) return `You have nothing called ${name}.`;
          return [
            `${thing.title}: ${thing.about}`,
            `Takes ${inWords(declared(thing.inputs))}.`,
            `Used ${plural(thing.uses, 'time')}.`,
            ...made
              .versions(agentId, thing.kind, name)
              .slice(0, 5)
              .map(
                ({ at, uses, error }, index) =>
                  `${index ? 'Earlier' : 'Now'}, from ${new Date(at).toLocaleString('en-US')}: used ${uses} times${error ? `, last error: ${error}` : ''}`,
              ),
            thing.code,
          ].join('\n');
        }
        const lines = [
          ...all.map(
            ({ kind, name: id, title, uses, error }) =>
              `${kind} ${id}: ${title}, used ${uses} times${error ? `, FAILED last time: ${error}` : ''}`,
          ),
          await data.tables(agentId),
        ];
        return lines.filter(Boolean).join('\n') || 'Nothing yet.';
      },
    }),
    tool({
      name: 'remove_built',
      description: 'Remove a tool or component you built and no longer need.',
      input: v.object({ name: v.string() }),
      run({ name }) {
        const thing = made.all(agentId).find(each => each.name === name);
        if (!thing) return `You have nothing called ${name}.`;
        made.remove(agentId, thing.kind, name);
        changed();
        return 'Removed.';
      },
    }),
  ];
}

const builders = [
  ...['use_database', 'run_code', 'build_tool', 'build_component'],
  ...['show_page', 'see_built', 'remove_built', 'task'],
];
