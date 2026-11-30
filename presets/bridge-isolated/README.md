# Bridge isolated preset

This opt-in DSH Web preset runs an agent with an empty system prompt, no preset tools, and no runtime-context contributions. It is useful for a session that should receive only the user's task text and DSH's ordinary message framing.

The preset is additive. Installing this bundle in the `web` profile adds the `bridge-isolated` choice without changing the profile's default or the `dsh-bridge` bundle:

```sh
dsh plugin --profile web add file:/absolute/path/to/dsh-bridge/presets/bridge-isolated
# Restart DSH Web so the new bundle loads.
dshctl new --cwd /path/to/workspace --preset bridge-isolated
```

Use a new session so the preset applies from its first request. Existing sessions retain their selected preset and history. The preset does not affect the Host-level title provider, which may make a separate auxiliary title request from the first user message.

## What the plugin takes back

`dsh-base` gives every agent the `working_directory` tool and a required context line, `Current working directory: "..."`, which `includeRuntimeContext: false` cannot remove. The preset's plugin (`src/isolate.js`) denies that tool and registers an empty context of the same name in its own scope. A scoped context shadows the global one, and the registry drops an entry that is not required while runtime context is suppressed, so the persona row and the plugin only work together. The directory service keeps running: a session whose directory has been deleted still cannot take a turn, even though the agent never sees the path.

## Limits

This is a prompt and tool composition, not a security sandbox. It suppresses all runtime prompt context for the agent and exposes no tools from this preset; other profile-wide plugins may still contribute capabilities. Inspect the actual outbound request in a given profile before treating its context size as zero beyond the empty system prompt and absent preset tools. `scripts/measure-context.mjs` fails when a request of this preset carries anything but the task text, so it is the check to run after a DSH upgrade: the tool and context names are that release's.

## Development

`npm test` runs without dsh: `src/isolate.js` takes the plugin context as its argument.
