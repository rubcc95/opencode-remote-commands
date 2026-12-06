import { spawn } from "node:child_process"
import { basename, join } from "node:path"
import { Plugin } from "@opencode/plugin"
import { createCommands, parseOptions, type Host } from "./commands.ts"
import { runShell } from "./shell.ts"

/** The server usually runs as the `opencode` binary itself; otherwise rely on PATH. */
function opencodeBinary(configured: unknown): string {
  if (typeof configured === "string" && configured) return configured
  return basename(process.execPath).startsWith("opencode") ? process.execPath : "opencode"
}

// Server part: runs inside the OpenCode server, so every client (TUI, Desktop, mobile) sees these commands.
export default Plugin.define({
  id: "rubcc95.remote-commands",
  async setup(ctx) {
    const options = parseOptions(ctx.options as Record<string, unknown>)
    const bin = opencodeBinary((ctx.options as Record<string, unknown>).opencodeBin)

    const host: Host = {
      async cwd(sessionID) {
        const session = await ctx.session.get({ sessionID })
        return session.subpath ? join(session.location.directory, session.subpath) : session.location.directory
      },
      assertShell: (sessionID, command) =>
        ctx.permission.assert({ sessionID: sessionID as never, action: "shell", resources: [command], save: [command] }),
      move: (sessionID, directory, delivery) => ctx.session.move({ sessionID, directory, delivery }),
      async note(sessionID, { description, text, delivery }) {
        await ctx.session.synthetic({ sessionID, description, text, delivery, resume: false })
      },
      runShell,
      async reload() {
        const child = spawn(bin, ["reload"], { detached: true, stdio: "ignore" })
        child.on("error", (error) => console.error(`[remote-commands] ${bin} reload failed: ${error.message}`))
        child.unref()
      },
    }

    await ctx.command.transform((editor) => {
      for (const command of createCommands(host, options)) editor.add(command)
    })
  },
})
