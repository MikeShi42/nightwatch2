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
You can leave it out if you use Ollama, oMLX, Splash or a cloud model.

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
- `pnpm eval:job deals "A tent under $250" gemma4:e4b` runs one job on a real
  model, with made-up email and calendar and the real web. It reports what
  happened and never decides whether tests pass.
