# Nightwatch

A Mac app for personal agents. They work while your Mac is idle, then bring you
a short list of what needs you.

## Run it

```bash
pnpm install
```

```bash
pnpm fetch-llama
```

```bash
pnpm start
```

`pnpm fetch-llama` gets llama.cpp, which runs the models Nightwatch downloads.
You can leave it out if you use Ollama, Splash or a cloud model.

Nightwatch uses `splash list` to discover installed Splash models. This requires
Splash 1.9.3 or later.

**Start local model servers automatically** in Settings defaults to on.
Nightwatch can start the selected model’s server when it needs it, including
after the server stops. To see models from a stopped provider, choose **Start**
for that provider in the model picker.

For a custom OpenAI-compatible server on this Mac, set its address in
`modelServer` and add a matching `modelServerStartup` entry in
`~/.nightwatch/settings.json`. Supply an absolute path to its executable and
pass the arguments separately. This example starts llama.cpp on port 8080.

```json
{
  "modelServer": "http://127.0.0.1:8080",
  "modelServerStartup": {
    "address": "http://127.0.0.1:8080",
    "command": "/opt/homebrew/bin/llama-server",
    "args": [
      "--host",
      "127.0.0.1",
      "--port",
      "8080",
      "--model",
      "/path/to/model.gguf"
    ]
  }
}
```

`pnpm package` makes `dist/Nightwatch-darwin-arm64/Nightwatch.app`. It isn't
signed with a certificate, so other Macs will warn about it.

## What runs

- **The app** (`packages/app`) only shows things. You can close it.
- **The daemon** (`packages/daemon`) does the work: schedules, agents,
  permissions, email, calendar and web. It can start when you log in.

## Where things are

| Place                                         | What                                                                                    |
| --------------------------------------------- | --------------------------------------------------------------------------------------- |
| `~/.nightwatch/settings.json`                 | Settings                                                                                |
| `~/.nightwatch/agents/<agent>/`               | Its instructions, memory, permissions, schedule, and the tools and components it built  |
| `~/.nightwatch/agents/<agent>/agent.json`     | Its name, constellation, and optional last day                                          |
| `~/Library/Application Support/Nightwatch 2/` | The list, held actions, history, conversations, agents' own databases, and `daemon.log` |
| `~/.nightwatch/skills/<skill>/SKILL.md`       | Your own skills, and your versions of built-in ones                                     |
| macOS Keychain                                | Sign-ins and keys                                                                       |

You can edit the files in `~/.nightwatch`. Changes apply when you save. If a
file has a mistake, the last good version stays in use and Main tells you.

Set `appearance.nav` in `settings.json` to `"list"` (the default) or
`"constellations"`. You can also switch with the button in the sidebar, ask Main
to change it, or pass `nav` to `nightwatch_update_settings`.

An agent’s `icon` in `agent.json` can be a named shape or an object with `stars`
and `lines`. Give it 5 to 7 distinct integer `[x, y]` cells from `[0, 0]` to
`[10, 8]`. Each line is a pair of zero-based indexes into `stars`. Main can
include a drawing when it creates an agent.

Set `NIGHTWATCH_HOME` and `NIGHTWATCH_DATA` to use other folders, such as for a
trial run.

## Skills

A skill is a written method for a kind of work, such as planning a trip. An
agent sees the descriptions of the skills it has, and loads the rest of one when
its work calls for it. Each agent has only the skills listed in its
`agent.json`. Turn them on in the agent’s settings, or ask Main, which also
picks them for agents it creates.

Skills use the common `SKILL.md` format, one folder each. The folder’s name is
the skill’s name:

```markdown
---
name: thank-you-notes
description: Write thank-you notes. Use after a gift or a visit.
---

Name the gift and how it’s used.
```

To add one by hand, put its folder in `~/.nightwatch/skills`, which Settings can
open for you. Nightwatch finds it without a restart. Then turn it on for the
agents that should have it.

Nightwatch looks in `~/.nightwatch/skills` first, then in the folders you add in
Settings under Skills, such as `~/.claude/skills`, then in the ones it comes
with. The first with a name is used. It only writes to `~/.nightwatch/skills`,
so changing any other skill saves your own copy. Agents can read a skill’s other
text files, but can’t run scripts in it.

The built-in skills are in `packages/daemon/skills`. Each starter job uses one.

## Built-in MCP servers

Connections offers a few MCP servers, such as Monarch, that connect in one
click. To build in another, add its name, a one-line note and its address to
`packages/daemon/src/known-servers.ts`. It needs to speak streamable HTTP, and
to sign in with OAuth or take a key.

## Configure it from another program

The daemon has an MCP server that can see and change everything about the setup.
It can't approve, decline or send anything for you.

```json
{
  "mcpServers": {
    "nightwatch": {
      "command": "/Applications/Nightwatch.app/Contents/MacOS/Nightwatch",
      "args": ["/Applications/Nightwatch.app/Contents/Resources/app/mcp.mjs"],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

It only needs Nightwatch to be running. A program that uses it can also loosen
an agent's permissions, so only give it to programs you trust. What it changes
shows up in Settings under Recent changes, with Undo.

It is also the way to debug: `nightwatch_state` shows what is running and
waiting, and `nightwatch_conversation` shows every step an agent took.

## Check it

- `pnpm check` runs types, lint, formatting and tests.
- `pnpm e2e` runs the real app. Its windows stay hidden; use `SHOW=1 pnpm e2e`
  to watch. Set `NIGHTWATCH_APP` to a packaged app to test that instead.

## Live model evals

`pnpm eval:live --list` lists the built-in scenarios and starter jobs. The
runner uses the only installed Splash model by default. Use
`--model splash/owner/model` to select one, pass an Ollama model ID, or set
`MODEL_SERVER` and use `--model server/model`.

Evals never start a model server, so that they share one copy of the model. For
Splash, start it before you run them. They look on port 8000, or `SPLASH_PORT`,
and wait up to two minutes if it is still loading:

```bash
splash serve --model unsloth/Qwen4-35B-A3B-MLX-4bit --port 8000
```

```bash
pnpm eval:live prompt "What can Mailroom do?"
pnpm eval:live prompt "Reply with READY" --expect READY
pnpm eval:live job --job deals --details "A tent under $250"
pnpm eval:live approval --decision both
pnpm eval:live job --job inbox --open
```

`--model chatgpt/gpt-6.2-sol` uses that ChatGPT model with your Nightwatch
sign-in. Name an exact model: scores from a moving name can’t be compared. Runs
count toward your plan. Evals only borrow the sign-in: they never refresh or
change it, so when it has expired they ask you to use ChatGPT in Nightwatch
first.

`--open` builds the app and, once a case's checks have run, opens its workspace
there, marked with an Eval badge, so you can review the report. Failed cases
open too. The accounts are still fake, so approving and declining are safe, and
the model stays live if you want to reply. Close the window to delete the
workspace and go on to the next case.

Each case gets a fresh workspace with fake accounts. The job scenario uses the
real web, as before. While agents work, the runner prints each step as it
happens and, when nothing has for 10 seconds, how long ago the agent was last
active. It then prints tool and conversation traces and exits nonzero if a check
fails. A prompt without `--expect` is for inspecting the trace. The existing
`pnpm eval:job` and `pnpm eval:approval` commands use the same runner and still
accept their existing arguments.

### Evals that Claude judges

```bash
pnpm eval:judge
pnpm eval:judge mixed-inbox quiet-night --times 3
pnpm eval:judge --model chatgpt/gpt-6-luna --effort low
```

Each scenario in `evals/scenarios/judged.ts` sets up made-up accounts, runs one
agent, and says in plain sentences what must and mustn’t happen. Claude reads
everything the agent did and left behind, and gives each sentence a pass, fail
or unsure with its evidence. It needs the `claude` command, signed in, and runs
count toward your Claude plan. The China flights scenario uses the real web. The
others that search use a made-up one, with known answers and traps such as old
prices, wrong reviews and pages that don’t open. Add pages with `fillWeb`.

Agents use `chatgpt/gpt-6.2-sol` and the judge is `claude-opus-5-6` unless you
name others. Every verdict and report says which models made it.

Runs go five at a time on ChatGPT, and one at a time on a model on this Mac.
`evals/results` keeps each run’s `trace.md`, `chat.png` and `verdict.json`, and
a `report.md` for the batch. Git ignores it. The command exits nonzero unless
every sentence passes. When you disagree with the judge, make the sentence
clearer.

### Evals from your own agents

```bash
pnpm eval:save
pnpm eval:save mailroom --list
pnpm eval:save mailroom my-case --turn 4
pnpm eval:run my-case
```

`eval:save` alone lists your agents. With a name, it copies your agents and one
thing an agent was asked to do, with the email and events it had seen, into
`evals/private/my-case`. It only reads from Nightwatch, which must be running.
Git ignores the folder, since it holds real email. Edit its files to try a
change. Put what the agent should have done in `expected.md`; `original.md` has
what it did.

`eval:run` replays the case with fake accounts and the model it was saved with,
then opens the agent's chat in a separate app window with a yellow “Eval” bar.
Use `--model` for another model or `--no-open` to stay in the terminal. A
`checks.ts` in the folder can default-export an async function that gets
`{ harness, agentId, check }`.

A replay starts a new chat, without what was said before. Email the agent only
listed has no text, a long email has only the parts it read, and memory is as it
was when you saved. The accounts are fake, but the web and any links in the
email are real.

### Scenarios

To add a scenario, default-export an `EvalCase` or an array of cases from a
TypeScript module and run it with `pnpm eval:live ./path/to/scenario.ts`. The
runner supplies the harness so a scenario can send messages, inspect state,
answer approvals, and check what happened. For example, in `evals/my-case.ts`:

```ts
import type { EvalCase } from './runner.ts';

export default {
  name: 'main-replies',
  async run({ harness, setupJob, settle, check }) {
    await setupJob('inbox');
    await harness.api.finishSetup();
    await harness.api.send({ agentId: 'main', text: 'Reply with READY.' });
    await settle('Waiting for Main');
    const { entries } = await harness.api.conversation({ agentId: 'main' });
    check(
      entries.some(
        entry => entry.kind === 'agent' && entry.text.includes('READY'),
      ),
      'Main replied with READY',
    );
  },
} satisfies EvalCase;
```
