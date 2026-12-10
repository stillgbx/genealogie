import { computed, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { usePrefsStore } from '@/stores/prefs'
import { parseTree, type Person, type Source, type Tree } from '@/model/schema'

/** Where the real tree is served in dev (vite.config.ts), and the fictitious one shipped with the app. */
const PRIVATE_URL = '/data/tree.json'
const DEMO_URL = `${import.meta.env.BASE_URL}demo/tree.json`

export const useTreeStore = defineStore('tree', () => {
  /** The tree as the file has it. */
  const file = shallowRef<Tree | null>(null)
  const prefs = usePrefsStore()
  /** The tree seen from the reader's reference person when they chose one (a person of the file). */
  const tree = computed<Tree | null>(() => {
    const f = file.value
    const root = prefs.root
    return f && root && root !== f.root && f.persons.some((p) => p.id === root) ? { ...f, root } : f
  })
  /** `demo`: no real file was found, the fictitious tree is shown. */
  const origin = ref<'private' | 'demo' | null>(null)
  const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  /** Validation problems of the loaded file, as `path: message`. */
  const issues = ref<string[]>([])

  const persons = computed(() => new Map<string, Person>(tree.value?.persons.map((p) => [p.id, p])))
  const sources = computed(() => new Map<string, Source>(tree.value?.sources.map((s) => [s.id, s])))
  const media = computed(() => new Map(tree.value?.media.map((m) => [m.id, m])))

  async function fetchJson(url: string): Promise<unknown | undefined> {
    const res = await fetch(url, { cache: 'no-store' })
    // The dev server answers a missing file with the app's index.html: only JSON counts.
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return undefined
    return res.json()
  }

  async function load() {
    status.value = 'loading'
    issues.value = []
    try {
      let raw = await fetchJson(PRIVATE_URL)
      origin.value = raw === undefined ? 'demo' : 'private'
      raw ??= await fetchJson(DEMO_URL)
      const parsed = parseTree(raw)
      file.value = parsed.tree
      issues.value = parsed.issues
      status.value = parsed.tree ? 'ready' : 'error'
    } catch {
      status.value = 'error'
    }
  }

  return { file, tree, origin, status, issues, persons, sources, media, load }
})
