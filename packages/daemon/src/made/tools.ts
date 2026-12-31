import {
  componentName,
  library,
  MadeInputSchema,
  plural,
  toolName,
  type Block,
} from '@nightwatch/shared';
import { randomUUID } from 'node:crypto';
import * as v from 'valibot';
import { clip, tool, type AnyTool } from '../tool.ts';
import type { ToolContext } from '../tools.ts';
import type { StoredPage } from './pages.ts';
import { isAppDrawn, isReady, readySource, tryPage } from './render.ts';
import {
  inputSchema,
  resultInWords,
  runScript,
  scriptError,
} from './scripts.ts';

const code = (about: string) =>
  v.pipe(v.string(), v.minLength(1), v.maxLength(40_000), v.description(about));
const phrase = (most: number, about: string) =>
  v.pipe(
    v.string(),
    v.minLength(1),
    v.transform(text => clip(text.trim(), most)),
    v.description(about),
  );

const HOW_TO_CODE =
  'JavaScript. Call your other tools with `await tools.name({...})`, which gives you their text. End with `return`. No network, files or imports.';
const READY = Object.entries(library)
  .map(([name, params]) => `${name} (${params})`)
  .join('; ');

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
        input: inputSchema(thing.inputs),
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

  /** The code of every component of its own that these use. */
  const sources = (blocks: Block[]) =>
    Object.fromEntries(
      blocks.flatMap(({ component }) => {
        if (isReady(component)) return [];
        const thing = own(component);
        if (!thing)
          throw new Error(
            `There is no component ${component}. Ready to use: ${[...Object.keys(library), ...made.names(agentId, 'component')].join(', ')}.`,
          );
        return [[component, thing.code]];
      }),
    );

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
        title: phrase(60, 'What the user sees. Example: Price history lookup'),
        about: phrase(500, 'What it does and when to use it'),
        inputs: v.optional(v.array(MadeInputSchema), []),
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
        const checked = inputSchema(thing.inputs)['~standard'].validate(
          thing.example,
        );
        if (checked.issues)
          return `Not saved. The example doesn’t fit: ${checked.issues.map(({ message }) => message).join(' ')}`;
        const result = await runScript(thing.code, others(), {
          input: thing.example,
        });
        const error = scriptError(result);
        if (error) return `Not saved. It failed with your example: ${error}`;
        made.save(agentId, 'tool', name, thing);
        changed();
        return `Saved. You can call ${name} from your next step. With your example it gave:\n${clip(resultInWords(result), 1500)}`;
      },
    }),
    tool({
      name: 'build_component',
      description: `Write a React component for your pages, when the ready ones don’t fit or the user wants another look. Use see_built with a ready one’s name to copy its code and change it. Ready ones: ${READY}.`,
      input: v.object({
        name: v.pipe(
          v.string(),
          v.regex(componentName, 'Use a name such as SpendingBars.'),
        ),
        about: phrase(500, 'What it shows and what each parameter is'),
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
        const tried = await tryPage(
          [{ component: name, params: thing.example }],
          { [name]: thing.code },
        );
        if ('error' in tried)
          return `Not saved. It failed with your example: ${tried.error}`;
        made.save(agentId, 'component', name, {
          ...thing,
          title: name,
          inputs: [],
        });
        changed();
        return `Saved. Use it in show_page. With your example it reads:\n${clip(tried.text, 1500)}`;
      },
    }),
    tool({
      name: 'show_page',
      description: `Show the user a report, plan or comparison as a page, made of components. Use it when a few lines won’t do. Ready components: ${READY}. You can use your own too.`,
      input: v.object({
        name: phrase(50, 'What it is. Example: December report'),
        headline: phrase(
          80,
          'The one thing to know. Example: You’re $96 ahead so far',
        ),
        summary: v.optional(phrase(300, 'One or two sentences below it')),
        parts: v.pipe(
          v.array(
            v.object({
              component: v.string(),
              params: v.record(v.string(), v.unknown()),
            }),
          ),
          v.minLength(1),
          v.maxLength(20),
        ),
        buttons: v.pipe(
          v.optional(
            v.pipe(v.array(phrase(40, 'A button')), v.maxLength(3)),
            [],
          ),
          v.description(
            'What you can do next if they press it. Example: Raise dining to $450',
          ),
        ),
        links: v.optional(
          v.pipe(
            v.array(
              v.object({
                label: phrase(40, 'Such as: Open the listing'),
                url: v.pipe(v.string(), v.url(), v.startsWith('https://')),
              }),
            ),
            v.maxLength(6),
          ),
          [],
        ),
        from: v.optional(
          phrase(120, 'What it is based on. Example: 3 months of receipts'),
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
        summary = '',
        from = '',
        ...rest
      }) {
        const tried = await tryPage(parts, sources(parts));
        if ('error' in tried) return `Not shown. A part failed: ${tried.error}`;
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
            parts.flatMap(({ component }) => {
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
        const listed =
          onList && agentId !== 'main'
            ? filed.file({
                agentId,
                component: 'page',
                topic: `page-${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`,
                title: name,
                reason: clip(headline, 60),
                pageId: page.id,
              })
            : '';
        return `The user can see it now. ${listed} page:${page.id}`.replaceAll(
          '  ',
          ' ',
        );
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
