# dsh-bridge

![Claude Code, Codex and OpenCode cross a stone bridge to DeepSeek Harness](docs/bridge.svg)

Lets Claude Code (or any shell) drive DeepSeek Harness sessions. A plugin inside `dsh web`
opens a small local HTTP API, and the `dshctl` CLI talks to it: create a session, send a task,
wait for the agent's answer, read the transcript. Every session is a normal web-UI session,
so you can watch it in the browser.

Works only with dsh **0.2.2-rc.1**. On any other version `dshctl health` reports
`compatible: false` and the other commands fail.

## Install

Requires Node 22+ and dsh 0.2.2-rc.1. Run from the repo folder (bash or PowerShell):

```bash
dsh plugin --profile web add "file:$PWD/plugin"
```

Restart `dsh web`. Then make `dshctl` callable and add the Claude Code agent:

**Linux / macOS**

```bash
mkdir -p ~/.local/bin ~/.claude/agents
ln -sfn "$PWD/cli/dshctl.js" ~/.local/bin/dshctl            # ~/.local/bin must be on PATH
ln -sfn "$PWD/agent/dsh-coder.md" ~/.claude/agents/dsh-coder.md
```

**Windows (PowerShell)**

```powershell
Add-Content $PROFILE "function dshctl { node '$PWD\cli\dshctl.js' @args }"
New-Item -ItemType Directory -Force "$HOME\.claude\agents"
Copy-Item agent\dsh-coder.md "$HOME\.claude\agents\"
```

Check: `dshctl health` should show `"ready": true`.

After `git pull`, refresh the plugin and restart `dsh web` with one command (a second `add`
alone does not update it):

```bash
node scripts/reinstall.mjs
```

It restarts `dsh web` the way it last ran. If the running plugin is older than 0.6.0, stop
`dsh web` yourself once first.

## Use

```bash
dshctl sessions                          # open sessions
dshctl new --cwd /abs/path               # new session in that folder; prints its id
dshctl send <id> "task text"             # waits for the agent and prints the answer
dshctl read <id>                         # transcript, including tool calls
dshctl archive <id> --stop               # what "delete" is in dsh
```

`dshctl --help` lists everything. In Claude Code, `@agent-dsh-coder <task>` hands a coding
task to DSH agents through `dshctl`.

`dshctl server` shows which `dsh web` serves the bridge; `--stop` and `--start` stop it and start
it again detached. Everything works the same on Linux, macOS and Windows.

The bridge listens at `http://127.0.0.1:3721`; set `DSH_BRIDGE_URL` if your `dsh web` uses
another port.
