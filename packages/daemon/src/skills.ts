import type { SkillDefinition } from '@flue/runtime';
import type { SkillDetail, SkillList, SkillSummary } from '@nightwatch/shared';
import { skillTitle } from '@nightwatch/shared';
import { dump, FAILSAFE_SCHEMA, load } from 'js-yaml';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Files } from './files.ts';
import { clip } from './tool.ts';

const MAIN_FILE = 'SKILL.md';
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const LONGEST_NAME = 64;
/** What the shared SKILL.md format allows. */
const LONGEST_DESCRIPTION = 1024;
/** Far more than a skill needs. They keep a wrong folder from being read whole. */
const BIGGEST_FILE = 200_000;
const MOST_FILES = 200;

/** Every text file of a skill by its path, SKILL.md too. */
export type SkillFiles = Record<string, string>;

interface Place {
  from: SkillSummary['from'];
  folder: string;
}
interface Parsed {
  description: string;
  instructions: string;
  /** Everything in the heading, so what we don't use is kept. */
  heading: Record<string, unknown>;
}

export interface SkillText {
  name: string;
  description: string;
  instructions: string;
  files?: { path: string; text: string }[] | undefined;
}

const isFolder = (path: string) =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

const full = (path: string) =>
  path.startsWith('~/') ? join(homedir(), path.slice(2)) : path;

const short = (path: string) =>
  path.startsWith(`${homedir()}/`)
    ? `~/${path.slice(homedir().length + 1)}`
    : path;

function parse(text: string): Parsed {
  const found =
    /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/.exec(
      text,
    );
  if (!found)
    throw new Error(
      'SKILL.md has to start with a description between --- lines.',
    );
  const heading = load(found[1] ?? '', { schema: FAILSAFE_SCHEMA });
  if (typeof heading !== 'object' || !heading || Array.isArray(heading))
    throw new Error('The lines between --- have to be “name: value”.');
  const { description } = heading as Record<string, unknown>;
  if (typeof description !== 'string' || !description.trim())
    throw new Error('It has no description.');
  const instructions = (found[2] ?? '').trim();
  if (!instructions) throw new Error('It has no instructions.');
  return {
    description: clip(
      description.replaceAll(/\s+/g, ' ').trim(),
      LONGEST_DESCRIPTION,
    ),
    instructions,
    heading: heading as Record<string, unknown>,
  };
}

const words = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The text files in a skill's folder, and whether that is all there is. */
function textFiles(folder: string) {
  const files: SkillFiles = {};
  let whole = true;
  const look = (within: string) => {
    const entries = readdirSync(join(folder, within), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = within ? `${within}/${entry.name}` : entry.name;
      if (entry.name === '.DS_Store') continue;
      if (entry.name.startsWith('.') || entry.name === 'node_modules') {
        whole = false;
        continue;
      }
      if (entry.isDirectory()) {
        look(path);
        continue;
      }
      // Links are left out, since they can lead anywhere on this Mac.
      const at = join(folder, path);
      if (
        !entry.isFile() ||
        statSync(at).size > BIGGEST_FILE ||
        Object.keys(files).length >= MOST_FILES
      ) {
        whole = false;
        continue;
      }
      const text = readFileSync(at, 'utf8');
      if (text.includes('\0') || text.includes('\uFFFD')) whole = false;
      else files[path] = text;
    }
  };
  look('');
  return { files, whole };
}

const safePath = (path: string) =>
  path !== MAIN_FILE &&
  !path.includes('\\') &&
  !path.includes('\0') &&
  path
    .split('/')
    .every(part => part && !part.startsWith('.') && part !== 'node_modules');

/**
 * Know-how that agents load when their work calls for it, one folder each.
 * The user's own come first, then the folders they added, then the ones that
 * come with Nightwatch. Only the user's own are ever written to, so changing
 * another makes a copy that is used in its place.
 */
export class Skills {
  #files: Files;
  #builtIn: string | undefined;
  #good = new Map<string, Parsed>();

  constructor(options: { files: Files; builtIn: string | undefined }) {
    this.#files = options.files;
    this.#builtIn = options.builtIn;
    // There from the start, so the user can find it and put skills in.
    mkdirSync(this.#own(), { recursive: true, mode: 0o700 });
  }

  #own = () => join(this.#files.home, 'skills');

  #places = (): Place[] => [
    { from: 'you', folder: this.#own() },
    ...this.#files
      .settings()
      .skillFolders.map(folder => ({ from: 'folder' as const, folder })),
    ...(this.#builtIn
      ? [{ from: 'nightwatch' as const, folder: this.#builtIn }]
      : []),
  ];

  #found(name: string): Place[] {
    if (!NAME.test(name) || name.length > LONGEST_NAME) return [];
    return this.#places().filter(({ folder }) =>
      existsSync(join(full(folder), name, MAIN_FILE)),
    );
  }

  has = (name: string) => this.#found(name).length > 0;

  #need(name: string): Place {
    const [place] = this.#found(name);
    if (!place) throw new Error(`There is no skill called ${name}.`);
    return place;
  }

  #parse = (place: Place, name: string) =>
    parse(readFileSync(join(full(place.folder), name, MAIN_FILE), 'utf8'));

  #summary(name: string, place: Place): SkillSummary {
    let description = '';
    let problem: string | null = null;
    try {
      if (!NAME.test(name) || name.length > LONGEST_NAME)
        throw new Error(
          'Its folder’s name can only have lowercase letters, numbers and single hyphens.',
        );
      ({ description } = this.#parse(place, name));
    } catch (error) {
      problem = words(error);
    }
    return {
      name,
      description,
      from: place.from,
      ...(place.from === 'folder' ? { folder: place.folder } : {}),
      covers: place.from === 'you' && this.#found(name).length > 1,
      problem,
    };
  }

  list(): SkillList {
    const skills = new Map<string, SkillSummary>();
    for (const place of this.#places()) {
      const folder = full(place.folder);
      if (!isFolder(folder)) continue;
      for (const name of readdirSync(folder).sort())
        if (!skills.has(name) && existsSync(join(folder, name, MAIN_FILE)))
          skills.set(name, this.#summary(name, place));
    }
    return {
      skills: [...skills.values()].sort((a, b) => a.name.localeCompare(b.name)),
      own: short(this.#own()),
      folders: this.#files.settings().skillFolders.map(path => ({
        path,
        found: isFolder(full(path)),
      })),
    };
  }

  get(name: string): SkillDetail {
    const place = this.#need(name);
    return {
      ...this.#summary(name, place),
      instructions: this.#parse(place, name).instructions,
      files: Object.keys(this.#others(place, name)),
    };
  }

  /** What one of a skill's other files says. */
  file(name: string, path: string): string | undefined {
    const texts = this.#others(this.#need(name), name);
    return Object.hasOwn(texts, path) ? texts[path] : undefined;
  }

  #others(place: Place, name: string): SkillFiles {
    const { files } = textFiles(join(full(place.folder), name));
    return Object.fromEntries(
      Object.entries(files).filter(([path]) => safePath(path)),
    );
  }

  /** Those with the most of these words first. No words gives them all. */
  search(text: string): SkillSummary[] {
    const wanted = text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(word => word.length > 2);
    const usable = this.list().skills.filter(({ problem }) => !problem);
    if (!wanted.length) return usable;
    return usable
      .map(skill => {
        const all = `${skill.name} ${skill.description}`.toLowerCase();
        return {
          skill,
          hits: wanted.filter(word => all.includes(word)).length,
        };
      })
      .filter(({ hits }) => hits > 0)
      .sort((a, b) => b.hits - a.hits)
      .map(({ skill }) => skill);
  }

  /** Reads one an agent uses. A broken one keeps its last good version. */
  #used(
    name: string,
  ): { place: Place; parsed: Parsed; problem?: string } | null {
    const [place] = this.#found(name);
    if (!place) return null;
    try {
      const parsed = this.#parse(place, name);
      this.#good.set(name, parsed);
      return { place, parsed };
    } catch (error) {
      const parsed = this.#good.get(name) ?? {
        description: '',
        instructions: '',
        heading: {},
      };
      return { place, parsed, problem: words(error) };
    }
  }

  /** What to give an agent. A skill that is gone is left out until it's back. */
  forAgent = (names: string[]): SkillDefinition[] =>
    [...new Set(names)].flatMap(name => {
      const used = this.#used(name);
      if (!used?.parsed.instructions) return [];
      const { place, parsed } = used;
      return [
        {
          name,
          description: parsed.description,
          instructions: parsed.instructions,
          files: this.#others(place, name),
        },
      ];
    });

  /** Says which of the skills in use are broken. */
  check(names: string[]) {
    for (const { id } of this.#files.problems())
      if (id.startsWith('skill:')) this.#files.clearProblem(id);
    for (const name of new Set(names)) {
      const used = this.#used(name);
      if (used?.problem)
        this.#files.reportProblem({
          id: `skill:${name}`,
          title: `Can’t read the ${skillTitle(name)} skill`,
          detail: `${used.problem} ${used.parsed.instructions ? 'The last version that worked is still in use.' : 'Agents work without it for now.'}`,
        });
    }
  }

  /** The name it gets as a folder. */
  nameFor(title: string): string {
    const name = title
      .toLowerCase()
      .normalize('NFKD')
      .replaceAll(/\p{M}/gu, '')
      .replaceAll(/[^a-z0-9]+/g, '-')
      .slice(0, LONGEST_NAME)
      .replaceAll(/^-+|-+$/g, '');
    if (!name) throw new Error('Give it a name with letters or numbers.');
    return name;
  }

  create({ name, ...text }: SkillText) {
    if (this.has(name))
      throw new Error(`There already is a skill called ${name}.`);
    this.#save(name, {}, {}, text);
  }

  change({ name, ...text }: Partial<SkillText> & { name: string }) {
    const place = this.#need(name);
    let now: Parsed;
    try {
      now = this.#parse(place, name);
    } catch (error) {
      // Writing it whole is how a broken one is mended.
      if (!text.description || !text.instructions) throw error;
      now = { description: '', instructions: '', heading: {} };
    }
    this.#save(name, now.heading, this.#others(place, name), {
      description: text.description ?? now.description,
      instructions: text.instructions ?? now.instructions,
      files: text.files,
    });
  }

  #save(
    name: string,
    heading: Record<string, unknown>,
    others: SkillFiles,
    { description, instructions, files = [] }: Omit<SkillText, 'name'>,
  ) {
    for (const { path } of files)
      if (!safePath(path))
        throw new Error(
          `${path} isn’t a place inside the skill. Use a path such as examples/one.md.`,
        );
    const top = dump(
      { ...heading, name, description: description.trim() },
      { lineWidth: -1 },
    );
    const text = `---\n${top}---\n\n${instructions.trim()}\n`;
    // Nothing is written that couldn't be read again.
    parse(text);
    this.setOwn(name, {
      ...others,
      ...Object.fromEntries(files.map(({ path, text }) => [path, text])),
      [MAIN_FILE]: text,
    });
  }

  delete(name: string) {
    const place = this.#need(name);
    if (place.from === 'nightwatch')
      throw new Error('That skill comes with Nightwatch, so it stays.');
    if (place.from === 'folder')
      throw new Error(
        `That skill is in ${place.folder}, which Nightwatch only reads. Delete it there.`,
      );
    this.setOwn(name, null);
  }

  /** The user's own version as it is on disk, to change back to. */
  own(name: string): SkillFiles | null {
    const folder = join(this.#own(), name);
    if (!NAME.test(name) || !existsSync(join(folder, MAIN_FILE))) return null;
    return Object.fromEntries(
      Object.entries(textFiles(folder).files).sort(([a], [b]) =>
        a < b ? -1 : 1,
      ),
    );
  }

  setOwn(name: string, files: SkillFiles | null) {
    if (!NAME.test(name)) throw new Error(`There is no skill called ${name}.`);
    const folder = join(this.#own(), name);
    const before = this.own(name) ?? {};
    if (!files) {
      if (!existsSync(folder)) return;
      if (!textFiles(folder).whole)
        throw new Error(
          `This skill has files that Nightwatch couldn’t bring back, such as pictures. Delete it in Finder: ${folder}`,
        );
      rmSync(folder, { recursive: true });
      return;
    }
    for (const [path, text] of Object.entries(files))
      this.#files.write(`skills/${name}/${path}`, text);
    for (const path of Object.keys(before))
      if (!(path in files)) rmSync(join(folder, path), { force: true });
  }

  addFolder(chosen: string) {
    const path = resolve(full(chosen));
    if (!isFolder(path)) throw new Error(`There is no folder at ${chosen}.`);
    if (existsSync(join(path, MAIN_FILE)))
      throw new Error(
        'That is a single skill. Choose the folder that holds it.',
      );
    const { skillFolders } = this.#files.settings();
    if (
      path === resolve(this.#own()) ||
      skillFolders.some(each => resolve(full(each)) === path)
    )
      throw new Error('Nightwatch already looks there.');
    this.#setFolders([...skillFolders, short(path)]);
  }

  removeFolder(path: string) {
    this.#setFolders(
      this.#files.settings().skillFolders.filter(each => each !== path),
    );
  }

  #setFolders(skillFolders: string[]) {
    this.#files.updateSettings(settings => ({ ...settings, skillFolders }));
  }
}
