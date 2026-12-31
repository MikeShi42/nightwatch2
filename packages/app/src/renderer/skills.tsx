import {
  Button,
  Buttons,
  Chevron,
  Switch,
  TextField,
} from '@nightwatch/components';
import {
  MOST_NAME,
  plural,
  skillTitle,
  type AgentDetail,
  type SkillDetail,
  type SkillList,
  type SkillSummary,
} from '@nightwatch/shared';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Markdown from 'react-markdown';
import { call, useView } from './store.ts';
import { useAction } from './use-action.ts';
import { useReturnFocus } from './use-return-focus.ts';

/**
 * Skills are files the user can change by hand, so they are read again when
 * anything changes and when the user comes back to the window.
 */
function useFresh(load: () => Promise<unknown>) {
  const { state } = useView();
  useEffect(() => {
    const read = () => {
      void load().catch(() => undefined);
    };
    read();
    window.addEventListener('focus', read);
    return () => {
      window.removeEventListener('focus', read);
    };
  }, [load, state]);
}

function useSkills() {
  const [list, setList] = useState<SkillList | null>(null);
  const load = useCallback(() => call('skills').then(setList), []);
  useFresh(load);
  return { list, load };
}

/** The list by where each skill is from, the user's own first. */
function inGroups(skills: SkillSummary[]) {
  const groups = new Map<string, SkillSummary[]>();
  const add = (title: string, wanted: (skill: SkillSummary) => boolean) => {
    const found = skills.filter(wanted);
    if (found.length) groups.set(title, found);
  };
  add('Yours', ({ from }) => from === 'you');
  for (const folder of new Set(skills.map(skill => skill.folder)))
    if (folder) add(folder, skill => skill.folder === folder);
  add('Built in', ({ from }) => from === 'nightwatch');
  return [...groups];
}

function SkillSections({
  skills,
  row,
}: {
  skills: SkillSummary[];
  row: (skill: SkillSummary) => ReactNode;
}) {
  const [words, setWords] = useState('');
  const parts = words.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = skills.filter(({ name, description }) => {
    const all = `${skillTitle(name)} ${name} ${description}`.toLowerCase();
    return parts.every(part => all.includes(part));
  });
  return (
    <>
      <TextField
        type="search"
        aria-label="Search skills"
        placeholder="Search"
        value={words}
        onChange={event => {
          setWords(event.target.value);
        }}
      />
      {inGroups(shown).map(([title, found]) => (
        <section className="rows" key={title}>
          <h2>{title}</h2>
          {found.map(row)}
        </section>
      ))}
      {!shown.length && <p className="settings-note">Nothing matches.</p>}
    </>
  );
}

const Problem = ({ text }: { text: string | null }) =>
  text && (
    <p className="nw-problem" role="alert">
      {text}
    </p>
  );

/** Which skills one agent has. */
export function AgentSkills({ agentId }: { agentId: string }) {
  const { list, load } = useSkills();
  const { state } = useView();
  const [agent, setAgent] = useState<AgentDetail | null>(null);
  const { busy, problem, act } = useAction();
  const loadAgent = useCallback(
    () => call('agent', { agentId }).then(setAgent),
    [agentId],
  );
  useEffect(() => {
    void loadAgent().catch(() => undefined);
  }, [loadAgent, state]);
  if (!list || !agent) return null;
  return (
    <>
      <div>
        <h2>Skills</h2>
        <small className="skills-about">
          Methods that {agent.name} reads when its work calls for one. Add and
          change skills in Settings.
        </small>
      </div>
      <Problem text={problem} />
      <SkillSections
        skills={list.skills}
        row={({ name, description, problem: broken }) => {
          const on = agent.skills.includes(name);
          return (
            <div className="setting" key={name}>
              <span className="nw-grow">
                {skillTitle(name)}
                <small>{broken ?? description}</small>
              </span>
              <Switch
                aria-label={skillTitle(name)}
                checked={on}
                aria-disabled={busy}
                onClick={() => {
                  if (busy) return;
                  act(async () => {
                    await call('switchSkill', {
                      agentId,
                      skill: name,
                      on: !on,
                    });
                    await Promise.all([load(), loadAgent()]);
                  });
                }}
              />
            </div>
          );
        }}
      />
    </>
  );
}

function SkillForm(props: {
  label: string;
  /** Only a new one is still to be named. */
  naming?: boolean;
  note?: string | undefined;
  start: { description: string; instructions: string };
  onSave: (skill: {
    name: string;
    description: string;
    instructions: string;
  }) => Promise<unknown>;
  onClose: () => void;
}) {
  const { label, naming = false, note, start, onSave, onClose } = props;
  const [name, setName] = useState('');
  const [description, setDescription] = useState(start.description);
  const [instructions, setInstructions] = useState(start.instructions);
  const { busy, problem, act } = useAction();
  const id = useId();
  const ready =
    (!naming || name.trim()) && description.trim() && instructions.trim();
  return (
    <form
      className="page-edit skill-form"
      aria-label={label}
      onKeyDown={event => {
        if (event.key === 'Escape' && !busy) onClose();
      }}
      onSubmit={event => {
        event.preventDefault();
        if (busy || !ready) return;
        act(async () => {
          await onSave({ name, description, instructions });
          onClose();
        });
      }}
    >
      {naming && (
        <>
          <label htmlFor={`${id}-name`}>Name</label>
          <TextField
            id={`${id}-name`}
            autoFocus
            maxLength={MOST_NAME}
            placeholder="Thank-you notes"
            value={name}
            onChange={event => {
              setName(event.target.value);
            }}
          />
        </>
      )}
      <label htmlFor={`${id}-when`}>When to use it</label>
      <TextField
        id={`${id}-when`}
        maxLength={1024}
        placeholder="Write thank-you notes. Use after a gift or a visit."
        value={description}
        onChange={event => {
          setDescription(event.target.value);
        }}
      />
      <label htmlFor={`${id}-how`}>Instructions</label>
      <TextField.Area
        id={`${id}-how`}
        rows={14}
        autoFocus={!naming}
        value={instructions}
        onChange={event => {
          setInstructions(event.target.value);
        }}
      />
      {note && <small>{note}</small>}
      <Buttons>
        <Button kind="main" type="submit" disabled={busy || !ready}>
          Save
        </Button>
        <Button kind="quiet" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </Buttons>
      <Problem text={problem} />
    </form>
  );
}

/** One skill, opened. */
function OpenSkill({
  skill: { name, from, covers, problem: broken },
  onChanged,
  onDeleted,
}: {
  skill: SkillSummary;
  onChanged: () => Promise<unknown>;
  onDeleted: () => void;
}) {
  const [detail, setDetail] = useState<SkillDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const { busy, problem, act } = useAction();
  const { focusOnReturn, trigger } = useReturnFocus();
  const load = useCallback(
    async () => (broken ? undefined : setDetail(await call('skill', { name }))),
    [broken, name],
  );
  useFresh(load);
  if (!broken && !detail) return null;
  if (editing && detail)
    return (
      <SkillForm
        label={`Edit ${skillTitle(name)}`}
        note={
          from === 'you'
            ? undefined
            : 'Saving makes your own copy, which agents use instead. The original stays as it is.'
        }
        start={detail}
        onSave={async change => {
          await call('changeSkill', { ...change, name });
          await Promise.all([load(), onChanged()]);
        }}
        onClose={() => {
          focusOnReturn();
          setEditing(false);
        }}
      />
    );
  return (
    <div className="skill-more">
      {!broken && detail && (
        <>
          <div className="text-page-body markdown">
            <Markdown>{detail.instructions}</Markdown>
          </div>
          {detail.files.length > 0 && (
            <small>Comes with {plural(detail.files.length, 'file')}</small>
          )}
        </>
      )}
      <Buttons>
        {!broken && (
          <Button
            ref={trigger}
            onClick={() => {
              setEditing(true);
            }}
          >
            Edit
          </Button>
        )}
        {from === 'you' && (
          <Button
            kind="quiet"
            disabled={busy}
            onClick={() => {
              act(async () => {
                await call('deleteSkill', { name });
                onDeleted();
                await Promise.all([
                  onChanged(),
                  covers ? load() : Promise.resolve(),
                ]);
              });
            }}
          >
            {covers ? 'Use the original' : 'Delete'}
          </Button>
        )}
      </Buttons>
      <Problem text={problem} />
    </div>
  );
}

/** Every skill there is, and where they are found. */
export function Skills() {
  const { list, load } = useSkills();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { busy, problem, act } = useAction();
  const { focusOnReturn, trigger } = useReturnFocus();
  const newSkill = useRef<HTMLButtonElement>(null);
  const addFolder = useRef<HTMLButtonElement>(null);
  if (!list) return null;
  return (
    <div className="skills">
      <div className="text-page-head">
        <div className="nw-grow">
          <h2>Skills</h2>
          <small>
            Methods that agents read when their work calls for one. Turn them on
            in each agent’s settings.
          </small>
        </div>
        {!adding && (
          <Button
            ref={button => {
              newSkill.current = button;
              trigger(button);
            }}
            onClick={() => {
              setAdding(true);
            }}
          >
            New skill
          </Button>
        )}
      </div>
      {adding && (
        <SkillForm
          label="New skill"
          naming
          start={{ description: '', instructions: '' }}
          onSave={async skill => {
            await call('createSkill', skill);
            await load();
          }}
          onClose={() => {
            focusOnReturn();
            setAdding(false);
          }}
        />
      )}
      <SkillSections
        skills={list.skills}
        row={skill => {
          const { name, description, problem: broken, covers } = skill;
          const isOpen = open === name;
          return (
            <div className="skill" key={name}>
              <Button
                className="nw-accordion"
                aria-expanded={isOpen}
                onClick={() => {
                  setOpen(isOpen ? null : name);
                }}
              >
                <Chevron open={isOpen} />
                {skillTitle(name)}
              </Button>
              <small>{broken ? `Can’t be used: ${broken}` : description}</small>
              {isOpen && (
                <OpenSkill
                  skill={skill}
                  onChanged={load}
                  onDeleted={() => {
                    // Its button goes too, so the focus needs a place.
                    if (!covers) setOpen(null);
                    newSkill.current?.focus();
                  }}
                />
              )}
            </div>
          );
        }}
      />
      <section className="rows">
        <h2>Folders</h2>
        <p>
          You can add skills by hand too. Each is a folder with a SKILL.md file
          in it.
        </p>
        <div className="setting">
          <span className="nw-grow">
            {list.own}
            <small>Your own skills</small>
          </span>
          <Button
            aria-label="Open your skills folder"
            aria-disabled={busy}
            onClick={() => {
              if (busy) return;
              act(async () => {
                const wrong = await window.nightwatch.openSkillsFolder();
                if (wrong) throw new Error(wrong);
              });
            }}
          >
            Open
          </Button>
        </div>
        {list.folders.map(({ path, found }) => (
          <div className="setting" key={path}>
            <span className="nw-grow">
              {path}
              <small>
                {found
                  ? 'Nightwatch only reads this one'
                  : 'This folder isn’t there right now.'}
              </small>
            </span>
            <Button
              kind="quiet"
              aria-label={`Stop using ${path}`}
              disabled={busy}
              onClick={() => {
                act(async () => {
                  await call('removeSkillFolder', { path });
                  await load();
                  addFolder.current?.focus();
                });
              }}
            >
              Remove
            </Button>
          </div>
        ))}
        <div className="add-time-start">
          <Button
            ref={addFolder}
            aria-disabled={busy}
            onClick={() => {
              if (busy) return;
              act(async () => {
                const path = await window.nightwatch.pickFolder();
                if (!path) return;
                await call('addSkillFolder', { path });
                await load();
              });
            }}
          >
            Add a folder
          </Button>
        </div>
        <Problem text={problem} />
      </section>
    </div>
  );
}
