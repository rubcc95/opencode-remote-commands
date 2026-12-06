import { stat } from "node:fs/promises"
import { homedir } from "node:os"
import { isAbsolute, join, resolve } from "node:path"
import type { ShellOptions, ShellResult } from "./shell.ts"

export type Delivery = "steer" | "queue"

export interface Invocation {
  readonly sessionID: string
  readonly prompt: { readonly text: string }
  readonly delivery: Delivery
}

export interface Command {
  readonly name: string
  readonly description: string
  readonly execute: (input: Invocation) => Promise<void>
}

/** The slice of the plugin context the commands use, so tests can fake it. */
export interface Host {
  /** Absolute working directory of the session. */
  cwd(sessionID: string): Promise<string>
  /** Resolves when allowed; rejects when denied or rejected. */
  assertShell(sessionID: string, command: string): Promise<void>
  move(sessionID: string, directory: string, delivery: Delivery): Promise<void>
  /** Shows text in the session without starting the agent. */
  note(sessionID: string, input: { description: string; text: string; delivery: Delivery }): Promise<void>
  runShell(command: string, options: ShellOptions): Promise<ShellResult>
  /** Starts a full reload of every location. Must not wait for it: the reload also unloads this plugin. */
  reload(): Promise<void>
}

export interface Options {
  readonly shell: string
  readonly timeoutMs: number
  readonly maxOutputBytes: number
  readonly askPermission: boolean
}

export function parseOptions(raw: Record<string, unknown> | undefined): Options {
  const value = raw ?? {}
  const str = (key: string, fallback: string) =>
    typeof value[key] === "string" ? (value[key] as string) : fallback
  const num = (key: string, fallback: number) => {
    const v = value[key]
    return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback
  }
  return {
    shell: str("shell", process.env.SHELL || "/bin/sh"),
    timeoutMs: num("timeoutMs", 60_000),
    maxOutputBytes: num("maxOutputBytes", 16_384),
    askPermission: value.askPermission !== false,
  }
}

export function expandHome(path: string, home = homedir()): string {
  if (path === "~") return home
  if (path.startsWith("~/")) return join(home, path.slice(2))
  return path
}

/** Resolves a `/cd` argument against the session's current directory. Empty means home. */
export function resolveTarget(arg: string, cwd: string, home = homedir()): string {
  const trimmed = unquote(arg.trim())
  if (!trimmed) return home
  const expanded = expandHome(trimmed, home)
  return isAbsolute(expanded) ? resolve(expanded) : resolve(cwd, expanded)
}

function unquote(text: string) {
  const quoted = /^(["'])(.*)\1$/.exec(text)
  return quoted ? quoted[2]! : text
}

function fence(text: string) {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length))
  const ticks = "`".repeat(longest + 1)
  return `${ticks}\n${text.replace(/\n$/, "")}\n${ticks}`
}

export function formatShell(command: string, cwd: string, result: ShellResult, options: Options): string {
  const status = result.timedOut
    ? `timed out after ${options.timeoutMs} ms`
    : result.code === null
      ? "failed to start"
      : `exit ${result.code}`
  const lines = [`\`$ ${command}\` in \`${cwd}\` (${status})`]
  if (result.truncated) lines.push(`Output truncated to the last ${options.maxOutputBytes} bytes.`)
  lines.push(result.output.trim() ? fence(result.output) : "(no output)")
  return lines.join("\n\n")
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function createCommands(host: Host, options: Options): Command[] {
  const sh: Command = {
    name: "sh",
    description: "Run a shell command",
    async execute({ sessionID, prompt, delivery }) {
      const command = prompt.text.trim()
      if (!command) {
        await host.note(sessionID, { description: `/sh`, text: `Usage: /sh <command>`, delivery })
        return
      }
      const description = `$ ${command}`
      if (options.askPermission) {
        try {
          await host.assertShell(sessionID, command)
        } catch (error) {
          await host.note(sessionID, { description, text: `\`$ ${command}\` was not run: ${errorMessage(error)}`, delivery })
          return
        }
      }
      const cwd = await host.cwd(sessionID)
      const result = await host.runShell(command, {
        shell: options.shell,
        cwd,
        timeoutMs: options.timeoutMs,
        maxOutputBytes: options.maxOutputBytes,
      })
      await host.note(sessionID, { description, text: formatShell(command, cwd, result, options), delivery })
    },
  }

  const cd: Command = {
    name: "cd-server",
    description: "Change session directory",
    async execute({ sessionID, prompt, delivery }) {
      const cwd = await host.cwd(sessionID)
      const target = resolveTarget(prompt.text, cwd)
      const description = `/cd-server ${target}`
      const info = await stat(target).catch(() => undefined)
      if (!info?.isDirectory()) {
        await host.note(sessionID, { description, text: `Cannot cd: \`${target}\` is not a directory.`, delivery })
        return
      }
      if (target === cwd) {
        await host.note(sessionID, { description, text: `Already in \`${target}\`.`, delivery })
        return
      }
      try {
        await host.move(sessionID, target, delivery)
      } catch (error) {
        await host.note(sessionID, { description, text: `Cannot cd to \`${target}\`: ${errorMessage(error)}`, delivery })
        return
      }
      await host.note(sessionID, { description, text: `Session moved from \`${cwd}\` to \`${target}\`.`, delivery })
    },
  }

  const reload: Command = {
    name: "reload-server",
    description: "Reload configuration",
    async execute({ sessionID, delivery }) {
      // Report first: the reload unloads this plugin, so nothing after it is guaranteed to run.
      await host.note(sessionID, { description: `/reload-server`, text: "Reloading OpenCode configuration.", delivery })
      await host.reload()
    },
  }

  return [sh, cd, reload]
}
