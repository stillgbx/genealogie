// What the server and its supervisor share about the running version and an update in progress.

/** `git log` format: sha, subject, ISO date, separated by US (0x1f). */
export const GIT_FORMAT = '--format=%H%x1f%s%x1f%cI'

export interface Commit {
  sha: string
  subject: string
  date: string
}

export function parseCommits(out: string): Commit[] {
  return out.split('\n').filter(Boolean).map((line) => {
    const [sha = '', subject = '', date = ''] = line.split('\x1f')
    return { sha, subject, date }
  })
}

export type UpdateStep = 'fetch' | 'deps' | 'build' | 'restart' | 'rollback'

/** Written by the supervisor into the status file, read back by the app during the update. */
export interface UpdateStatus {
  state: 'running' | 'done' | 'failed'
  step: UpdateStep | null
  /** The steps this update goes through; `deps` only when package-lock.json changed. */
  steps: UpdateStep[]
  failedStep: UpdateStep | null
  from: string | null
  to: string | null
  startedAt: number
  finishedAt: number | null
  error: string | null
  rolledBack: boolean
  /** The last lines of output of the current step. */
  log: string[]
}

/** An update still "running" after this long was cut short (the supervisor stopped on the way). */
export const STALE_MS = 30 * 60_000

export function initialStatus(from: string | null, now: number): UpdateStatus {
  return { state: 'running', step: 'fetch', steps: ['fetch'], failedStep: null, from, to: null, startedAt: now, finishedAt: null, error: null, rolledBack: false, log: [] }
}

/** A status read from disk, an interrupted one recognised as failed. */
export function normalizeStatus(s: UpdateStatus, now: number): UpdateStatus {
  return s.state === 'running' && now - s.startedAt > STALE_MS ? { ...s, state: 'failed', failedStep: s.step, step: null, error: 'interrupted' } : s
}
