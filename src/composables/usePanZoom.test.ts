import { afterEach, describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { usePanZoom } from './usePanZoom'

describe('usePanZoom', () => {
  let scope = effectScope()
  afterEach(() => { scope.stop(); document.body.innerHTML = '' })

  async function surface() {
    scope = effectScope()
    const el = document.createElement('div')
    el.setPointerCapture = () => {}
    document.body.append(el)
    const pz = scope.run(() => usePanZoom(ref(el)))!
    await nextTick()
    const press = (type: string, button: number, x: number) =>
      el.dispatchEvent(new PointerEvent(type, { button, clientX: x, clientY: 0, pointerId: 1, bubbles: true, cancelable: true }))
    return { el, pz, press }
  }

  it('pans with the right button as with the main one', async () => {
    const { pz, press } = await surface()
    press('pointerdown', 2, 0)
    press('pointermove', 2, 30)
    press('pointerup', 2, 30)
    expect(pz.x.value).toBe(30)
  })

  it('leaves the other buttons alone', async () => {
    const { pz, press } = await surface()
    press('pointerdown', 1, 0)
    press('pointermove', 1, 30)
    expect(pz.x.value).toBe(0)
  })

  it('keeps the browser menu off the surface', async () => {
    const { el } = await surface()
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    el.dispatchEvent(menu)
    expect(menu.defaultPrevented).toBe(true)
  })
})
