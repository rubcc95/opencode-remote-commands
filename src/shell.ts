import { spawn } from "node:child_process"

export interface ShellResult {
  /** Exit code, or `null` when the process was killed (timeout) or failed to start. */
  readonly code: number | null
  readonly output: string
  readonly timedOut: boolean
  /** True when output exceeded `maxOutputBytes` and only the tail was kept. */
  readonly truncated: boolean
}

export interface ShellOptions {
  readonly shell: string
  readonly cwd: string
  readonly timeoutMs: number
  readonly maxOutputBytes: number
}

/** Runs `command` through `shell -c`, merging stdout and stderr and keeping only the last `maxOutputBytes`. */
export function runShell(command: string, options: ShellOptions): Promise<ShellResult> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let size = 0
    let truncated = false
    let timedOut = false

    const keep = (chunk: Buffer) => {
      chunks.push(chunk)
      size += chunk.length
      while (size > options.maxOutputBytes && chunks.length > 0) {
        truncated = true
        const excess = size - options.maxOutputBytes
        const first = chunks[0]!
        if (first.length <= excess) {
          chunks.shift()
          size -= first.length
        } else {
          chunks[0] = first.subarray(excess)
          size -= excess
        }
      }
    }

    const child = spawn(options.shell, ["-c", command], {
      cwd: options.cwd,
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    })
    child.stdout.on("data", keep)
    child.stderr.on("data", keep)

    const timer = setTimeout(() => {
      timedOut = true
      // Kill the whole process group so pipelines and background children die too.
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL")
      } catch {
        child.kill("SIGKILL")
      }
    }, options.timeoutMs)

    let settled = false
    const finish = (code: number | null, extra?: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (extra) keep(Buffer.from(extra))
      resolve({ code, output: Buffer.concat(chunks).toString("utf8"), timedOut, truncated })
    }
    child.on("error", (error) => finish(null, `${error.message}\n`))
    child.on("close", (code) => finish(timedOut ? null : code))
  })
}
