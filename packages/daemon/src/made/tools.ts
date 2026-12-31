import {
  colorNames,
  componentName,
  library,
  plural,
  readShape,
  shapeProblem,
  toolName,
  type Block,
  type Drawn,
} from '@nightwatch/shared';
import { randomUUID } from 'node:crypto';
import * as v from 'valibot';
import { cut, prose, tool, type AnyTool, type Shown } from '../tool.ts';
import type { ToolContext } from '../tools.ts';
import { lookAt, seenInWords, type Seen } from './look.ts';
import { readMdx, type Part } from './mdx.ts';
import type { StoredPage } from './pages.ts';
import {
  compile,
  isAppDrawn,
  isReady,
  readySource,
  tryPage,
} from './render.ts';
import { resultInWords, runScript, scriptError } from './scripts.ts';
import { inWords, misfit } from './shapes.ts';

const code = (about: string) =>
  v.pipe(v.string(), v.minLength(1), v.maxLength(40_000), v.description(about));

const HOW_TO_CODE =
  'JavaScript. Call your other tools with `await tools.name({...})`, which gives you their text. End with `return`. No network, files or imports.';
const READY = Object.keys(library).join(', ');
const takes = (whose: string) =>
  v.pipe(
    v.string(),
    v.maxLength(8000),
    v.description(
      `Everything ${whose} takes, as one TypeScript object type with nothing left vague. Lists and objects can sit inside each other. Calls are checked against it. Example: { trips: { route: string; price: number; stops?: string[]; legs: { from: string; to: string; minutes?: number }[] }[] }. Write {} if it takes nothing.`,
    ),
  );
const COLORS = `For every color use these variables, as in color: 'var(--text)'. The app fills them in to suit its dark or light look, so a color of your own, such as #fff, may not be readable: ${Object.entries(
  colorNames,
)
  .map(([name, about]) => `${name} (${about})`)
  .join(', ')}.`;

/** What a component takes, told in few words. */
const componentLine = (name: string, takes: v.GenericSchema, about: string) =>
  `- ${name} ${inWords(takes)}: ${about}`;
const READY_LINES = Object.entries(library).map(([name, takes]) =>
  componentLine(name, takes, v.getDescription(takes) ?? ''),
);

/** What a thing takes has to be clear, and its example has to show it. */
const badExample = (thing: {
  takes: string;
  example: Record<string, unknown>;
}): string | null => {
  const vague = shapeProblem(thing.takes);
  if (vague) return `What it takes isn’t clear: ${vague}`;
  const wrong = misfit(readShape(thing.takes), thing.example);
  return wrong && `The example doesn’t fit: ${wrong}`;
};

/** Words for every model, and a picture for one that can look at it. */
const withPicture = (text: string, { picture }: Seen): string | Shown =>
  picture
    ? {
        output: [
          { type: 'text', text },
          { type: 'image', data: picture, mimeType: 'image/png' },
        ],
      }
    : text;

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
        input: readShape(thing.takes),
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
  /** How components will look to the user, with this code. */
  const look = (parts: Drawn[], code: Record<string, string>, picture = true) =>
    lookAt(
      context.draw,
      parts,
      Object.fromEntries(
        Object.entries(code).map(([name, each]) => [name, compile(each)]),
      ),
      picture && context.seesPictures(),
    );
  const own = (name: string) => made.get(agentId, 'component', name);

  /** What is wrong with a component before it is drawn. */
  const wrongWith = (part: Block): string | null => {
    if (typeof part === 'string') return null;
    const { component, params } = part;
    if (isReady(component)) return misfit(library[component], params);
    const thing = own(component);
    if (thing) return misfit(readShape(thing.takes), params);
    const names = [
      ...Object.keys(library),
      ...made.names(agentId, 'component'),
    ];
    return `There is no component ${component}. Write words and tables as Markdown, or use: ${names.join(', ')}.`;
  };
  const naming = ({ block, line }: Part) =>
    `Line ${line}${typeof block === 'string' ? '' : `, ${block.component}`}`;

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
    return thing
      ? [componentLine(name, readShape(thing.takes), thing.about)]
      : [];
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
        takes: takes('the tool'),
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
      description: `Write a React component for your pages, when Markdown and the ready ones don’t fit or the user wants another look. It is drawn with your example, and you hear how it looks. It is only saved if it can be read and nothing overlaps. Use see_built with a ready one’s name to copy its code and change it. Ready ones: ${READY}.`,
      input: v.object({
        name: v.pipe(
          v.string(),
          v.regex(componentName, 'Use a name such as SpendingBars.'),
        ),
        about: prose(500, 'What it shows and when to use it'),
        takes: takes('the component'),
        code: code(
          `One function with the same name, written in JSX. Style it with inline styles. ${COLORS} It has to fit pages from 380 to 670 pixels wide, so let rows wrap. The ready components and React’s hooks are there without imports.`,
        ),
        example: v.pipe(
          v.record(v.string(), v.unknown()),
          v.description(
            'Parameters to try it with. Use real ones, with the longest text and most rows you expect',
          ),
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
        const seen = await look([{ component: name, params: thing.example }], {
          [name]: thing.code,
        });
        if (seen.broken)
          return `Not saved. It failed with your example: ${seen.broken}`;
        if (seen.bad.length)
          return withPicture(
            `Not saved. Fix how it looks, then build it again.\n${seenInWords(seen)}`,
            seen,
          );
        made.save(agentId, 'component', name, {
          ...thing,
          title: name,
        });
        changed();
        return withPicture(
          `Saved. Use it in show_page. With your example it reads:\n${cut(tried.text, 6000, 'The rest was checked too.')}\n\n${seenInWords(seen)}`,
          seen,
        );
      },
    }),
    tool({
      name: 'preview_component',
      description:
        'See how a component looks with the values you give it, before you put it on a page. The user sees nothing. You hear about text that is hard to read, overlaps or is cut off, and get a picture if you can see pictures.',
      input: v.object({
        name: v.pipe(
          v.string(),
          v.description('One of your own components, or a ready one'),
        ),
        params: v.pipe(
          v.record(v.string(), v.unknown()),
          v.description('What to draw it with, such as the real values'),
        ),
      }),
      async run({ name, params }) {
        const part = { component: name, params };
        const wrong = wrongWith(part);
        if (wrong) return `Not drawn. ${wrong}`;
        const code = sources([part]);
        const tried = await tryPage([part], code);
        if ('error' in tried) return `It failed: ${tried.error}`;
        const seen = await look([part], code);
        if (seen.broken) return `It failed: ${seen.broken}`;
        return withPicture(
          `It reads:\n${cut(tried.text, 6000, 'The rest was checked too.')}\n\n${seenInWords(seen)}`,
          seen,
        );
      },
    }),
    tool({
      name: 'show_page',
      description: `Show the user a report, plan or comparison as a page, written in MDX. Use it when a few lines won’t do. Link each fact from the web to the page it came from, right where you state it. Finish checking your facts first, then call it once for each report, because every call shows the user another page. To correct or update a page you already showed, call it again with replaces, and they see only the new version.`,
      input: v.object({
        name: prose(50, 'What it is. Example: December report'),
        headline: prose(
          80,
          'The one thing to know. Example: You’re $96 ahead so far',
        ),
        add_to_user_list: v.pipe(
          v.optional(v.boolean(), true),
          v.description('Puts the page on the user’s list'),
        ),
        buttons: v.pipe(
          v.optional(
            v.pipe(v.array(prose(40, 'A button')), v.maxLength(10)),
            [],
          ),
          v.description(
            'Up to three things you can do next if they press it. Example: Raise dining to $450',
          ),
        ),
        replaces: v.optional(
          v.pipe(
            v.string(),
            v.description(
              'Only to correct or update a page you already showed: its id, which show_page gave you after “page:”. This page takes its place in the chat and on their list, so write it in full, as if it were the first, and don’t mention the old one. Leave out for a new report, such as one on another subject or for another week',
            ),
          ),
        ),
        body: v.pipe(
          v.string(),
          v.trim(),
          v.minLength(1),
          v.maxLength(40_000),
          v.description(
            [
              'The page below the headline, in MDX: Markdown for words, lists and tables, with components between them for numbers and charts, such as <Stats items={[{ value: 96, name: "Left" }]} />. Give components plain values only. No imports, variables or code. Link to sources inline, where you use them, as in “From $962 ([Cathay Pacific](https://…))”. Only https links open.',
              'Components, with what they take:',
              ...READY_LINES,
              ...mine,
            ].join('\n'),
          ),
        ),
      }),
      async run({
        name,
        headline,
        add_to_user_list: onList,
        buttons,
        replaces,
        body,
      }) {
        const replacedId = replaces?.trim().replace(/^page:/, '');
        const old = replacedId ? store.latestPage(replacedId) : undefined;
        if (replacedId && old?.agentId !== agentId)
          return `Not shown. You have no page ${replacedId}. Set replaces to the id show_page gave you after “page:”, or leave it out if this is a new report.`;
        const { parts, problems } = readMdx(body);
        const wrong = [
          ...problems.map(({ line, text }) => `Line ${line}: ${text}`),
          ...parts.flatMap(part => {
            const problem = wrongWith(part.block);
            return problem ? [`${naming(part)}: ${problem}`] : [];
          }),
        ];
        if (wrong.length) return `Not shown. ${wrong.join('\n')}`;
        const blocks = parts.map(({ block }) => block);
        const tried = await tryPage(blocks, sources(blocks));
        if ('error' in tried) {
          const broken = tried.part === undefined ? null : parts[tried.part];
          return `Not shown. ${broken ? `${naming(broken)}: ` : ''}${tried.error}`;
        }
        // The ready ones are known to look right.
        const mineOnIt = blocks.filter(
          (block): block is Drawn =>
            typeof block !== 'string' && !isReady(block.component),
        );
        const seen = mineOnIt.length
          ? await look(mineOnIt, sources(mineOnIt), false)
          : null;
        if (seen?.broken) return `Not shown. ${seen.broken}`;
        const page: StoredPage = {
          id: randomUUID(),
          agentId,
          name,
          title: headline,
          blocks,
          buttons,
          text: tried.text,
          looks: Object.fromEntries(
            blocks.flatMap(block => {
              if (typeof block === 'string') return [];
              const { component } = block;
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
          listed && `${listed} No need to tell_user about it.`,
          // The user still gets the facts, and a better one can follow.
          seen?.bad.length &&
            `But with these values it looks wrong. Fix the component with build_component, using these values as the example, then show the page again with replaces.\n${seenInWords(seen)}\n`,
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
            `Takes ${inWords(readShape(thing.takes))}.`,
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
  ...['preview_component', 'show_page', 'see_built', 'remove_built', 'task'],
];
