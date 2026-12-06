# @rubcc95/opencode-remote-commands

OpenCode server plugin with slash commands for clients that lack their own, such as the mobile app.

| Command | What it does |
| --- | --- |
| `/sh <command>` | Runs a shell command in the session directory and adds its output to the session without starting the model |
| `/cd-server [dir]` | Moves the session to another directory. Supports `~` and relative paths; no argument means home |
| `/reload-server` | Runs `opencode reload` |

The `-server` suffix avoids duplicate entries next to the TUI's own `/cd` and `/reload`
([anomalyco/opencode#66019](https://github.com/anomalyco/opencode/issues/66019)).

The model does not run when you use `/sh`, but it reads the output the next time the session runs.

## Install

Add it to `plugins` in `~/.config/opencode/opencode.jsonc`:

```jsonc
{ "plugins": ["@rubcc95/opencode-remote-commands@0.1.0"] }
```

## Options

```jsonc
{
  "plugins": [
    {
      "package": "@rubcc95/opencode-remote-commands@0.1.0",
      "options": { "timeoutMs": 120000 }
    }
  ]
}
```

| Option | Default | Description |
| --- | --- | --- |
| `shell` | `$SHELL`, or `/bin/sh` | Shell used by `/sh`, called with `-c` |
| `timeoutMs` | `60000` | Kills the command after this time |
| `maxOutputBytes` | `16384` | Keeps only the end of longer output |
| `askPermission` | `true` | Checks `shell` permission rules before running |
| `opencodeBin` | detected | Binary used by `/reload-server` |

## Security

`/sh` runs commands as the user who runs the OpenCode server. Anyone who can use a paired client can use it.

It checks your `shell` [permission rules](https://opencode.ai/docs/permissions/), so it only asks for approval when a rule
resolves to `ask`. The whole command line is checked as one resource: unlike the built-in shell tool, compound commands
such as `a && b` are not split, so do not rely on `deny` patterns to block part of a command.

## Development

Uses [bun](https://bun.com).

```sh
bun install
bun run test # type check
```

Releases are published to npm from GitHub Actions when a `v*` tag is pushed.
