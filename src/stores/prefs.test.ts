import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { usePrefsStore } from './prefs'
import { useSettingsStore } from './settings'

describe('the settings follow the account', () => {
  const sent: unknown[] = []
  beforeEach(() => {
    localStorage.clear()
    sent.length = 0
    setActivePinia(createPinia())
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        sent.push(JSON.parse(String(init.body)))
        return new Response('{}', { headers: { 'content-type': 'application/json' } })
      }
      const body = { cuts: [], display: { theme: 'tokyo-night', appearance: 'light' } }
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
    }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('takes them from the account, then sends it each change', async () => {
    const settings = useSettingsStore()
    const prefs = usePrefsStore()
    await prefs.load()
    expect(settings.theme).toBe('tokyo-night')
    expect(settings.appearance).toBe('light')
    await nextTick()
    expect(sent).toEqual([])

    settings.theme = 'dracula'
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ display: { theme: 'dracula', appearance: 'light' } })
  })
})
