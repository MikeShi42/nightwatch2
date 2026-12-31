import { jobs } from '@nightwatch/shared';
import { startHarness, type Harness } from '@nightwatch/testkit';
import { mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

async function ready() {
  const h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  await h.daemon.idle();
  return h;
}

/** Writes a skill the way a person would, by hand. */
async function put(
  folder: string,
  name: string,
  text: string,
  more: Record<string, string> = {},
) {
  await mkdir(join(folder, name), { recursive: true });
  for (const [file, words] of Object.entries({ 'SKILL.md': text, ...more }))
    await writeFile(join(folder, name, file), words);
}
const skillText = (about: string, body: string) =>
  `---\nname: any\ndescription: ${about}\n---\n\n${body}\n`;

const ask = async (h: Harness, text: string) => {
  await h.api.send({ agentId: 'main', text });
  await h.daemon.idle();
};
const skillsOf = async (h: Harness, agentId: string) =>
  (await h.api.agent({ agentId })).skills;
/** Every scripted reply was used, and none of the checks inside one failed. */
async function wentWell(h: Harness, agentId: string) {
  expect(h.model.unused()).toEqual([]);
  const { entries } = await h.api.conversation({ agentId });
  expect(entries.filter(({ kind }) => kind === 'error')).toEqual([]);
}
const own = (h: Harness, name: string, file = 'SKILL.md') =>
  join(h.options.home, 'skills', name, file);

test('there is a built-in skill for every starter job, and its agent has it', async () => {
  for (const { id, accounts } of jobs) {
    await using h = await startHarness();
    await h.api.chooseModel({ provider: 'ollama', id: 'test-model' });
    await h.api.chooseJob({ job: id });
    if ('gmail' in accounts) {
      await h.api.connect({
        account: 'gmail',
        address: 'maya@fernhill.example',
      });
      await h.until(state => state.gmail !== null);
    }
    await h.api.createFirstAgent({ details: '' });
    const { agentId } = h.api.state().setup;
    const [skill = ''] = await skillsOf(h, agentId ?? '');
    expect(await h.api.skill({ name: skill })).toMatchObject({
      from: 'nightwatch',
      problem: null,
    });
  }
});

test('an agent sees only its own skills, and loads one when it needs it', async () => {
  await using h = await ready();
  h.model.script(
    'Mailroom',
    ({ system, seen }) => {
      expect(system).toContain('**email-triage**');
      expect(system).not.toContain('**travel-planner**');
      // What it says costs nothing until it is needed.
      expect(system).not.toContain('Call list_new_email');
      expect(seen).toContain('email-triage');
      return [{ call: 'activate_skill', args: { name: 'email-triage' } }];
    },
    ({ seen }) => {
      expect(seen).toContain('Call list_new_email');
      return 'Nothing new.';
    },
  );
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  await wentWell(h, 'inbox');
  const { entries } = await h.api.conversation({ agentId: 'inbox' });
  expect(entries).toContainEqual(
    expect.objectContaining({
      steps: [
        expect.objectContaining({ title: 'Used the Email triage skill' }),
      ],
    }),
  );

  await h.api.switchSkill({
    agentId: 'inbox',
    skill: 'email-triage',
    on: false,
  });
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  expect(h.model.turns.at(-1)?.tools).not.toContain('activate_skill');
});

test('Main finds skills and makes an agent that has them', async () => {
  await using h = await ready();
  const create = (skills: string[]) => [
    {
      call: 'create_agent',
      args: { name: 'Lisbon', instructions: 'Plan Lisbon.', skills },
    },
  ];
  h.model.script(
    'Main',
    [{ call: 'search_skills', args: { words: 'plan a trip' } }],
    ({ seen }) => {
      expect(seen).toContain('travel-planner');
      expect(seen).not.toContain('email-triage');
      return create(['travel']);
    },
    ({ seen }) => {
      expect(seen).toContain('There is no skill called travel');
      return create(['travel-planner']);
    },
    'Lisbon is ready.',
  );
  await ask(h, 'Make an agent for my trip');
  await wentWell(h, 'main');
  expect(await skillsOf(h, 'lisbon')).toEqual(['travel-planner']);
  expect(await skillsOf(h, 'main')).toEqual([]);
});

test('an agent that has to ask shows the skills on the card', async () => {
  await using h = await ready();
  h.model.script(
    'Mailroom',
    [
      {
        call: 'create_agent',
        args: {
          name: 'Trip',
          instructions: 'Plan it.',
          skills: ['travel-planner'],
        },
      },
    ],
    'Asked.',
  );
  await h.api.runAgent({ agentId: 'inbox' });
  const [held] = await h.pending();
  expect(held?.items[0]?.proposedAgent?.skills).toEqual(['travel-planner']);
  await h.api.approve({ heldId: held?.id ?? '', include: ['Trip'], edits: {} });
  expect(await skillsOf(h, 'trip')).toEqual(['travel-planner']);
});

test('an agent writes a skill and takes it on, and both can be undone', async () => {
  await using h = await ready();
  h.model.script(
    'Mailroom',
    [
      {
        call: 'create_skill',
        args: {
          name: 'Invoice Filing',
          description: 'File invoices. Use for any bill.',
          instructions: 'Put the amount first.',
          files: [{ path: 'examples/one.md', text: 'Example one' }],
        },
      },
    ],
    ({ seen }) => {
      expect(seen).toContain('invoice-filing');
      return [{ call: 'choose_skills', args: { add: ['invoice-filing'] } }];
    },
    [{ call: 'activate_skill', args: { name: 'invoice-filing' } }],
    ({ seen }) => {
      expect(seen).toContain('Put the amount first.');
      expect(seen).toContain('examples/one.md');
      return 'Learned it.';
    },
  );
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  await wentWell(h, 'inbox');
  expect(await skillsOf(h, 'inbox')).toEqual([
    'email-triage',
    'invoice-filing',
  ]);
  expect(await readFile(own(h, 'invoice-filing'), 'utf8')).toContain(
    'description: File invoices. Use for any bill.',
  );
  const [chose, made] = h.api.state().changes;
  await h.api.undo({ changeId: chose?.id ?? 0 });
  expect(await skillsOf(h, 'inbox')).toEqual(['email-triage']);
  await h.api.undo({ changeId: made?.id ?? 0 });
  await expect(h.api.skill({ name: 'invoice-filing' })).rejects.toThrow();
});

test('changing a skill others may use waits for a yes, and a built-in one is copied', async () => {
  await using h = await ready();
  h.model.script(
    'Mailroom',
    [
      {
        call: 'change_skill',
        args: { name: 'email-triage', instructions: 'Archive nothing.' },
      },
    ],
    'Asked.',
  );
  await h.api.runAgent({ agentId: 'inbox' });
  const [held] = await h.pending();
  expect(held?.items[0]?.body).toContain('Archive nothing.');
  expect(await h.api.skill({ name: 'email-triage' })).toMatchObject({
    from: 'nightwatch',
  });
  await h.api.approve({
    heldId: held?.id ?? '',
    include: held?.items.map(({ key }) => key) ?? [],
    edits: {},
  });
  expect(await h.api.skill({ name: 'email-triage' })).toMatchObject({
    from: 'you',
    covers: true,
    instructions: 'Archive nothing.',
  });
  // The built-in one is still there underneath.
  await h.api.deleteSkill({ name: 'email-triage' });
  const back = await h.api.skill({ name: 'email-triage' });
  expect(back).toMatchObject({ from: 'nightwatch', covers: false });
  expect(back.instructions).toContain('list_new_email');
  await expect(h.api.deleteSkill({ name: 'email-triage' })).rejects.toThrow(
    'comes with Nightwatch',
  );
});

test('skills come from folders the user adds, which are never written to', async () => {
  await using h = await ready();
  const folder = join(h.root, 'my skills');
  const text = `---\nname: haiku\ndescription: Write a haiku.\nlicense: MIT\n---\nFive, seven, five.\n`;
  await put(folder, 'haiku', text, { 'words.txt': 'autumn' });
  await writeFile(join(folder, 'haiku', 'logo.png'), Buffer.from([1, 0, 2]));
  // Tools that manage skills often link to them.
  await put(join(h.root, 'far'), 'linked', skillText('Linked.', 'Far away.'));
  await symlink(join(h.root, 'far', 'linked'), join(folder, 'linked'));

  await expect(
    h.api.addSkillFolder({ path: join(folder, 'haiku') }),
  ).rejects.toThrow('the folder that holds it');
  await expect(
    h.api.addSkillFolder({ path: join(h.root, 'nowhere') }),
  ).rejects.toThrow();
  await h.api.addSkillFolder({ path: folder });
  const { skills, folders } = await h.api.skills();
  expect(folders).toEqual([{ path: folder, found: true }]);
  expect(
    skills.filter(({ from }) => from === 'folder').map(({ name }) => name),
  ).toEqual(['haiku', 'linked']);
  expect((await h.api.skill({ name: 'haiku' })).files).toEqual(['words.txt']);

  await h.api.changeSkill({
    name: 'haiku',
    description: 'Write a better haiku.',
    instructions: 'Mind the season.',
  });
  expect(await readFile(join(folder, 'haiku', 'SKILL.md'), 'utf8')).toBe(text);
  const copy = await readFile(own(h, 'haiku'), 'utf8');
  expect(copy).toContain('license: MIT');
  expect(copy).toContain('Mind the season.');
  expect(await readFile(own(h, 'haiku', 'words.txt'), 'utf8')).toBe('autumn');

  await h.api.removeSkillFolder({ path: folder });
  expect((await h.api.skills()).folders).toEqual([]);
  await expect(h.api.skill({ name: 'linked' })).rejects.toThrow();
});

test('a skill put in the user’s own folder by hand is there at once', async () => {
  await using h = await ready();
  // The folder is there from the start, so it can be opened in Finder.
  const folder = join(h.options.home, 'skills');
  expect((await h.api.skills()).own).toBe(folder);
  expect(await readdir(folder)).toEqual([]);
  await put(folder, 'haiku', skillText('Write a haiku.', 'Five, seven, five.'));
  // Other tools often leave a link to where they keep the real one.
  const elsewhere = join(h.root, 'elsewhere');
  await put(elsewhere, 'limerick', skillText('Write a limerick.', 'Rhyme.'));
  await symlink(join(elsewhere, 'limerick'), join(folder, 'limerick'));
  const { skills } = await h.api.skills();
  expect(skills.filter(({ from }) => from === 'you')).toMatchObject([
    { name: 'haiku', problem: null },
    { name: 'limerick', problem: null },
  ]);
  for (const skill of ['haiku', 'limerick'])
    await h.api.switchSkill({ agentId: 'inbox', skill, on: true });
  h.model.script('Mailroom', ({ system }) => {
    expect(system).toContain('Write a haiku.');
    expect(system).toContain('Write a limerick.');
    return 'Ready.';
  });
  await h.api.send({ agentId: 'inbox', text: 'Hello' });
  await h.daemon.idle();
  await wentWell(h, 'inbox');
});

test('a skill broken by hand keeps its last good version and says so', async () => {
  await using h = await ready();
  const folder = join(h.options.home, 'skills');
  await put(folder, 'greet', skillText('Greet people.', 'Say hi.'));
  await h.api.switchSkill({ agentId: 'inbox', skill: 'greet', on: true });
  expect(h.api.state().problems).toEqual([]);
  await put(folder, 'greet', 'No heading at all');
  expect(h.api.state().problems).toMatchObject([
    { title: 'Can’t read the Greet skill' },
  ]);
  h.model.script(
    'Mailroom',
    [{ call: 'activate_skill', args: { name: 'greet' } }],
    ({ seen }) => {
      expect(seen).toContain('Say hi.');
      return 'Hi.';
    },
  );
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  await wentWell(h, 'inbox');
  await put(folder, 'greet', skillText('Greet people.', 'Wave.'));
  expect(h.api.state().problems).toEqual([]);

  // One nobody uses is only marked in the list.
  await put(folder, 'spare', 'Nothing');
  expect(h.api.state().problems).toEqual([]);
  expect((await h.api.skills()).skills).toContainEqual(
    expect.objectContaining({
      name: 'spare',
      problem: expect.stringContaining('---') as string,
    }),
  );
});

test('a skill can’t reach outside its folder, or be lost with files we can’t restore', async () => {
  await using h = await ready();
  for (const name of ['../agents', '..', 'a/b'])
    await expect(h.api.skill({ name })).rejects.toThrow('no skill');
  h.model.script(
    'Main',
    [
      {
        call: 'create_skill',
        args: {
          name: 'sneaky',
          description: 'x',
          instructions: 'x',
          files: [{ path: '../../settings.json', text: '{}' }],
        },
      },
    ],
    ({ seen }) => {
      expect(seen).toContain('inside the skill');
      return 'No.';
    },
  );
  await ask(h, 'Try it');
  await wentWell(h, 'main');
  await expect(h.api.skill({ name: 'sneaky' })).rejects.toThrow();

  const folder = join(h.options.home, 'skills');
  await put(folder, 'drawn', skillText('Draws.', 'Draw.'));
  await writeFile(join(folder, 'drawn', 'logo.png'), Buffer.from([1, 0, 2]));
  await expect(h.api.deleteSkill({ name: 'drawn' })).rejects.toThrow('Finder');
  expect(await h.api.skill({ name: 'drawn' })).toBeTruthy();
});
