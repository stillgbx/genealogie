import { useIntervalFn } from '@vueuse/core'
import { ref, shallowRef } from 'vue'
import type { UpdateStatus } from '../../server/update.ts'
import type { VersionInfo } from '../../server/system.ts'

export type { UpdateStatus, VersionInfo }

/** While an update runs, its progress is read again at this pace. */
const POLL_MS = 2000

/**
 * What the home server says of itself (routes /api/system/*, server/app.ts): the running commit,
 * those waiting on origin/main, and the progress of an update. Without that server (Vite alone),
 * the routes do not exist: `info` stays null.
 */
export function useServerVersion() {
  const info = shallowRef<VersionInfo | null>(null)
  const status = shallowRef<UpdateStatus | null>(null)
  /** Why the server refused the last update request. */
  const refused = ref<string | null>(null)
  /** The update is done and this page reloads to take the new build. */
  const reloading = ref(false)
  /** This page saw the update running: at its end, the page it shows is the old build. */
  let watched = false

  const polling = useIntervalFn(() => void readStatus(), POLL_MS, { immediate: false })

  async function readStatus() {
    try {
      const res = await fetch('/api/system/update', { cache: 'no-store' })
      if (res.ok) status.value = ((await res.json()) as { status: UpdateStatus | null }).status
    } catch {
      // The server is restarting: the last status stands.
    }
    const s = status.value
    if (s?.state === 'running') {
      watched = true
      polling.resume()
      return
    }
    polling.pause()
    if (watched && s?.state === 'done' && s.to && s.to !== s.from && !reloading.value) {
      reloading.value = true
      window.setTimeout(() => window.location.reload(), 1500)
    }
  }

  /** Reads the version again; `force` has the server run `git fetch` (else its one-minute cache). */
  async function refresh(force = false) {
    try {
      const res = await fetch(`/api/system/version${force ? '?refresh=1' : ''}`, { cache: 'no-store' })
      if (!res.ok || !res.headers.get('content-type')?.includes('json')) throw new Error(String(res.status))
      info.value = (await res.json()) as VersionInfo
    } catch {
      info.value = null
      return
    }
    await readStatus()
  }

  async function requestUpdate() {
    refused.value = null
    try {
      const res = await fetch('/api/system/update', { method: 'POST' })
      const body = (await res.json()) as { status?: UpdateStatus; error?: string }
      if (!res.ok || !body.status) throw new Error(body.error ?? String(res.status))
      status.value = body.status
      watched = true
      polling.resume()
    } catch (err) {
      refused.value = (err as Error).message
    }
  }

  return { info, status, refused, reloading, refresh, requestUpdate }
}
