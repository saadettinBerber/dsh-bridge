# Bridge deliver preset

This opt-in DSH Web preset is `bridge-isolated` plus one tool: `deliver`. The agent receives only the caller's task
text, thinks and calls tools as usual, and hands every finished piece of its answer over with `deliver` instead of
writing a file. The caller follows the turn with `session/events` and reads each `deliver` call as it is logged, so
finished pieces arrive while the turn is still running.

```sh
dsh plugin --profile web add file:/absolute/path/to/dsh-bridge/presets/bridge-deliver
# Restart DSH Web so the new bundle loads.
dshctl new --cwd /path/to/workspace --preset bridge-deliver
```

## The tool

`deliver({items: [{id, text}, ...]})` knows no task. Each item carries an id the task gave and the piece's final
text; the tool checks that there is at least one item and that every id and text is a non-blank string, and answers
`Received: <ids>.`. A malformed call is a tool error the model sees and can correct. Delivering an id again replaces
it; which ids are expected, and whether a text is acceptable, is the caller's decision, not the tool's.

The caller reads a delivery from the `tool_call` item of `session/events` (`name: "deliver"`, `arguments`: the JSON
above). Ask with a `maxChars` large enough for the longest piece: `arguments` is clipped at `maxChars` (2000 by
default) like every transcript payload.

## Limits

Unlike `bridge-isolated`, the preset denies every profile-wide tool that exists when it loads (a knowledge-base plugin's
tools, for example), so the model is offered `deliver` alone. A real run without this denial showed why: a small local
model kept calling unreachable knowledge-base tools and never delivered. `deliver` lives in the preset's own layer; a
restriction there cannot use `allow: [...]`, because an agent sees that layer as an ancestor and a restriction filters
everything an agent inherits. Limits: a tool registered profile-wide after the preset loads, or one a plugin registers
in an agent's own scope, is not denied. The required working directory context of `dsh-base` is shadowed the way
[bridge-isolated](../bridge-isolated/README.md) does it. This is a prompt and tool composition, not a sandbox, and the Host's separate
title request is unaffected. The plugin imports `@deepseek-ai/dsh-tools`; it resolves
because `file:` installation copies the bundle beside the profile's shared `@deepseek-ai/*` packages.

## Development

`npm test` runs without dsh: the tool is plain `defineTool` options (`src/deliver.js`) and the installation takes the
plugin context and `defineTool` as arguments (`src/install.js`).
