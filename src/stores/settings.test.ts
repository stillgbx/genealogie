import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useSettingsStore } from './settings'

describe('settings of the account', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('takes the account settings and keeps them in this browser', async () => {
    const s = useSettingsStore()
    s.applyDisplay({ locale: 'en', appearance: 'dark', theme: 'dracula', layoutOrder: 'hourglass', layoutDirection: 'right' })
    expect(s.display).toEqual({ locale: 'en', appearance: 'dark', theme: 'dracula', layoutOrder: 'hourglass', layoutDirection: 'right' })
    await nextTick()
    expect(localStorage.getItem('genealogie.theme')).toBe('dracula')
    expect(localStorage.getItem('genealogie.scheme')).toBe('dark')
  })

  it('leaves this browser value where the account has none or one this version does not know', () => {
    const s = useSettingsStore()
    s.theme = 'forest'
    s.layoutOrder = 'compact'
    s.applyDisplay({ theme: 'gone', layoutDirection: 'sideways', locale: 'xx' })
    expect(s.display).toEqual({ locale: '', appearance: 'system', theme: 'forest', layoutOrder: 'compact', layoutDirection: 'down' })
  })
})
