import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { UpdateStatus } from './update.ts'

// Supervises the home server:   npm run serve   (what the Windows task runs)
//
// Starts server/index.ts as a child, restarts it when it falls, and applies an update when the app
// asks for one: the server passes the request on over Node's parent-child channel (IPC), since a
// server cannot replace itself. The update: `git fetch`, fast-forward to origin/main, `npm ci` if
// package-lock.json changed, build, restart, and the new server must say it is ready. A step that
// fails goes back to the commit before, builds it and restarts. Progress goes to the status file
// the server names (.state/update-status.json), which the app reads again while the server is down.
//
// Output (the server's and its own) goes to stdout: the task appends it to logs/server.log. The
// supervisor does not update itself: a change to this file needs the task restarted.

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
/** Time given to the new server to listen. */
const READY_TIMEOUT_MS = 2 * 60_000
const STOP_TIMEOUT_MS = 15_000
/** Lines of output kept in the status file: enough to read an error from the app. */
const TAIL = 40

const say = (msg: string) => console.log(`[supervisor] ${new Date().toISOString()} ${msg}`)

let child: ChildProcess | null = null
/** The server starting during an update: its output also goes to the status file. */
let capture: string[] | null = null
/** False while the supervisor stops: no more restarts. */
let wanted = true
let updating = false
let crashes = 0

function keep(tail: string[], text: string) {
  // eslint-disable-next-line no-control-regex
  tail.push(...text.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).filter((l) => l.trim()))
  if (tail.length > TAIL) tail.splice(0, tail.length - TAIL)
}

function startServer(): ChildProcess {
  const c = spawn(process.execPath, [join('server', 'index.ts')], { cwd: root, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true })
  child = c
  const startedAt = Date.now()
  const out = (d: Buffer) => {
    process.stdout.write(d)
    if (capture) keep(capture, d.toString())
  }
  c.stdout?.on('data', out)
  c.stderr?.on('data', out)
  c.on('message', (m: { type?: string; statusFile?: unknown; running?: unknown }) => {
    if (m?.type === 'update' && typeof m.statusFile === 'string') void update(m.statusFile, typeof m.running === 'string' ? m.running : null)
  })
  c.on('exit', (code, signal) => {
    if (child === c) child = null
    say(`server exited (code ${code}${signal ? `, ${signal}` : ''})`)
    // An update stops and starts the server itself.
    if (!wanted || updating) return
    crashes = Date.now() - startedAt > 60_000 ? 1 : crashes + 1
    const delay = Math.min(60_000, 1000 * 2 ** (crashes - 1))
    say(`restarting in ${delay / 1000} s`)
    setTimeout(() => { if (wanted && !updating && !child) startServer() }, delay)
  })
  say(`server started (pid ${c.pid})`)
  return c
}

/** A clean stop asked over IPC, forced after the delay. */
function stopServer(): Promise<void> {
  const c = child
  if (!c) return Promise.resolve()
  return new Promise((done) => {
    const timer = setTimeout(() => c.kill(), STOP_TIMEOUT_MS)
    c.once('exit', () => {
      clearTimeout(timer)
      done()
    })
    if (c.connected) c.send({ type: 'shutdown' })
    else c.kill()
  })
}

/** Starts the server and waits for it to say it is ready; false if it falls or stays silent. */
function startAndWait(): Promise<boolean> {
  const c = startServer()
  return new Promise((resolveReady) => {
    const done = (ok: boolean) => {
      clearTimeout(timer)
      c.off('message', onMessage)
      c.off('exit', onExit)
      resolveReady(ok)
    }
    const onMessage = (m: { type?: string }) => { if (m?.type === 'ready') done(true) }
    const onExit = () => done(false)
    const timer = setTimeout(() => done(false), READY_TIMEOUT_MS)
    c.on('message', onMessage)
    c.on('exit', onExit)
  })
}

/** A fixed command (no user input), its output to stdout and to `tail`. */
function run(cmd: string, tail: string[]): Promise<{ code: number | null; out: string }> {
  say(`$ ${cmd}`)
  return new Promise((done) => {
    let out = ''
    const p = spawn(cmd, { cwd: root, shell: true, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    const take = (d: Buffer | string) => {
      const s = d.toString()
      out += s
      process.stdout.write(s)
      keep(tail, s)
    }
    p.stdout.on('data', take)
    p.stderr.on('data', take)
    p.on('error', (err) => take(`${err.message}\n`))
    p.on('close', (code) => done({ code, out: out.trim() }))
  })
}

/**
 * `running`: the commit the server loaded. It may differ from HEAD (a `git pull` by hand without a
 * build): the update compares to it, so as not to call a server up to date when it is not.
 */
async function update(statusFile: string, running: string | null) {
  if (updating) return
  updating = true
  const status: UpdateStatus = {
    state: 'running', step: 'fetch', steps: ['fetch'], failedStep: null, from: running, to: null,
    startedAt: Date.now(), finishedAt: null, error: null, rolledBack: false, log: [],
  }
  // On Windows the rename fails (EPERM) if the server reads the file at that instant: try again.
  const save = () => {
    for (let i = 0; ; i++) {
      try {
        writeFileSync(`${statusFile}.tmp`, JSON.stringify(status, null, 2))
        renameSync(`${statusFile}.tmp`, statusFile)
        return
      } catch (err) {
        if (i === 9) return say(`update status not written: ${(err as Error).message}`)
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
      }
    }
  }
  // The output kept is that of the current step: a failed step's stays shown, the rollback's goes elsewhere.
  const step = async (name: UpdateStatus['step'] & string, cmd: string, tail: string[] | null = null) => {
    if (!tail && status.step !== name) status.log = []
    status.step = name
    save()
    const r = await run(cmd, tail ?? status.log)
    if (r.code !== 0) throw new Error(`${cmd} (code ${r.code})`)
    return r.out
  }
  const finish = (state: 'done' | 'failed') => {
    status.state = state
    status.step = null
    status.finishedAt = Date.now()
    save()
    updating = false
    if (wanted && !child) startServer()
  }

  let head: string | null = null
  let lockChanged = false
  /** True once the code, the dependencies or the build moved: before, nothing to undo. */
  let touched = false
  try {
    const branch = await step('fetch', 'git rev-parse --abbrev-ref HEAD')
    if (branch !== 'main') throw new Error(`the checkout is on branch "${branch}", not main`)
    head = await step('fetch', 'git rev-parse HEAD')
    await step('fetch', 'git fetch origin main')
    const to = (status.to = await step('fetch', 'git rev-parse origin/main'))
    const base = (status.from ??= head)
    if (to === head && to === base) {
      say('already up to date')
      return finish('done')
    }
    lockChanged = (await step('fetch', `git diff --name-only ${base} ${to}`)).split(/\r?\n/).includes('package-lock.json')
    status.steps = ['fetch', ...(lockChanged ? ['deps' as const] : []), 'build', 'restart']
    touched = true
    if (to !== head) await step('fetch', `git merge --ff-only ${to}`)
    if (lockChanged) {
      status.step = 'deps'
      save()
      await stopServer()
      await step('deps', 'npm ci')
    }
    await step('build', 'npm run build')
    status.step = 'restart'
    status.log = []
    save()
    await stopServer()
    capture = status.log
    const started = await startAndWait()
    capture = null
    if (!started) throw new Error('the new server did not start')
    say(`updated to ${to}`)
    finish('done')
  } catch (err) {
    capture = null
    status.failedStep = status.step
    status.error = (err as Error).message
    say(`update failed at ${status.step}: ${status.error}`)
    if (touched && head) await rollback(head, lockChanged, status, (cmd) => step('rollback', cmd, []))
    finish('failed')
  }
}

/** Back to the commit before: its code, its dependencies, its build, and a server that starts. */
async function rollback(head: string, lockChanged: boolean, status: UpdateStatus, exec: (cmd: string) => Promise<string>) {
  try {
    if ((await exec('git rev-parse HEAD')) !== head) await exec(`git reset --keep ${head}`)
    if (lockChanged) {
      await stopServer()
      await exec('npm ci')
    }
    await exec('npm run build')
    await stopServer()
    if (!(await startAndWait())) throw new Error('the previous version did not start either')
    status.rolledBack = true
    say(`rolled back to ${head}`)
  } catch (err) {
    status.error = `${status.error} — rollback failed: ${(err as Error).message}`
    say(`rollback failed: ${(err as Error).message}`)
  }
}

async function quit(signal: string) {
  if (!wanted) return
  wanted = false
  say(`${signal}: stopping`)
  await stopServer()
  process.exit(0)
}
process.on('SIGINT', () => void quit('SIGINT'))
process.on('SIGTERM', () => void quit('SIGTERM'))

say(`supervisor started in ${root}`)
// First install, or dist/ deleted: build before starting.
if (!existsSync(join(root, 'dist', 'index.html')) && (await run('npm run build', [])).code !== 0) {
  say('initial build failed: starting anyway, the server will say what is missing')
}
startServer()
