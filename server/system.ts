import { execFile } from 'node:child_process'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { type Commit, GIT_FORMAT, initialStatus, normalizeStatus, parseCommits, type UpdateStatus } from './update.ts'

// The running version and the update, for the routes /api/system/* (server/app.ts). The update
// itself is the supervisor's (server/supervisor.ts): this side writes the first status and asks.

export interface VersionInfo {
  /** Started by the supervisor: only then can it update. */
  supervised: boolean
  running: Commit | null
  /** Commits on origin/main the running one does not have, newest first. */
  available: Commit[] | null
  error: string | null
}

export interface System {
  version(refresh: boolean): Promise<VersionInfo>
  status(): Promise<UpdateStatus | null>
  /** Starts an update, or says why it cannot. */
  update(): Promise<{ status: UpdateStatus } | { refused: 'not-supervised' | 'running' }>
}

/** `git fetch` at most once a minute, unless asked. */
const FETCH_TTL_MS = 60_000
const MAX_COMMITS = 50

export function createSystem(root: string, statusFile: string, send?: (message: object) => void): System {
  const git = (args: string[]) => new Promise<string>((resolve, reject) => {
    execFile('git', args, { cwd: root, timeout: 60_000, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(stdout.trim())))
  })
  /** The commit loaded: HEAD at start, not that of a `git pull` made since. */
  const running = git(['log', '-1', GIT_FORMAT]).then((out) => parseCommits(out)[0] ?? null, () => null)
  let fetched: { at: number; available: Commit[] } | null = null
  let last: UpdateStatus | null = null

  async function status() {
    try {
      last = normalizeStatus(JSON.parse(await readFile(statusFile, 'utf8')) as UpdateStatus, Date.now())
    } catch (err) {
      // Missing: never updated. Unreadable (being written): the last reading stands.
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') last = null
    }
    return last
  }

  return {
    async version(refresh) {
      const current = await running
      if (!current) return { supervised: !!send, running: null, available: null, error: 'not a git checkout' }
      try {
        if (!fetched || refresh || Date.now() - fetched.at > FETCH_TTL_MS) {
          await git(['fetch', '--quiet', 'origin', 'main'])
          fetched = { at: Date.now(), available: parseCommits(await git(['log', GIT_FORMAT, '-n', String(MAX_COMMITS), `${current.sha}..origin/main`])) }
        }
        return { supervised: !!send, running: current, available: fetched.available, error: null }
      } catch (err) {
        return { supervised: !!send, running: current, available: null, error: (err as Error).message.split('\n')[0] || 'git fetch failed' }
      }
    },
    status,
    async update() {
      if (!send) return { refused: 'not-supervised' }
      if ((await status())?.state === 'running') return { refused: 'running' }
      const from = (await running)?.sha ?? null
      // Written at once: the app reads the status back as soon as it gets the answer.
      const s = initialStatus(from, Date.now())
      await mkdir(dirname(statusFile), { recursive: true })
      await writeFile(`${statusFile}.${process.pid}.tmp`, JSON.stringify(s, null, 2))
      await rename(`${statusFile}.${process.pid}.tmp`, statusFile)
      last = s
      fetched = null
      send({ type: 'update', statusFile, running: from })
      return { status: s }
    },
  }
}
