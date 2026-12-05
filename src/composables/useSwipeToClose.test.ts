import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useSwipeToClose } from './useSwipeToClose'

function sheet(scrollTop = 0) {
  const el = document.createElement('div')
  Object.defineProperty(el, 'scrollTop', { value: scrollTop })
  document.body.append(el)
  const onClose = vi.fn()
  const scope = effectScope()
  const state = scope.run(() => useSwipeToClose(ref(el), onClose, 'all'))!
  const touch = (type: string, y: number, at = 0) => {
    const e = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent
    const touches = type === 'touchend' ? [] : [{ clientX: 100, clientY: y }]
    Object.defineProperty(e, 'touches', { value: touches })
    Object.defineProperty(e, 'timeStamp', { value: at })
    el.dispatchEvent(e)
    return e
  }
  return { el, onClose, state, touch, scope }
}

describe('useSwipeToClose', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('follows a swipe down and closes past the threshold', async () => {
    const { onClose, state, touch } = sheet()
    await nextTick()
    touch('touchstart', 100)
    const move = touch('touchmove', 150)
    expect(move.defaultPrevented).toBe(true)
    expect(state.offset.value).toBe(50)
    touch('touchmove', 250)
    touch('touchend', 250)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('springs back from a short slow swipe, closes on a flick, leaves an upward one to the scroll', async () => {
    const { onClose, state, touch } = sheet()
    await nextTick()
    touch('touchstart', 100, 0)
    touch('touchmove', 140, 500)
    touch('touchend', 140, 520)
    expect(state.offset.value).toBe(0)
    expect(onClose).not.toHaveBeenCalled()
    touch('touchstart', 100, 1000)
    touch('touchmove', 140, 1040)
    touch('touchend', 140, 1050)
    expect(onClose).toHaveBeenCalledOnce()
    onClose.mockClear()
    touch('touchstart', 100)
    expect(touch('touchmove', 60).defaultPrevented).toBe(false)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('does nothing while the content is scrolled down', async () => {
    const { onClose, touch } = sheet(40)
    await nextTick()
    touch('touchstart', 100)
    expect(touch('touchmove', 300).defaultPrevented).toBe(false)
    touch('touchend', 300)
    expect(onClose).not.toHaveBeenCalled()
  })
})
