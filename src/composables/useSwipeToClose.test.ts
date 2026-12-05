import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useSwipeToClose } from './useSwipeToClose'

function sheet(scrollTop = 0) {
  // A sheet: a fixed header, and a content that scrolls.
  const el = document.createElement('div')
  const header = document.createElement('header')
  const content = document.createElement('div')
  Object.defineProperty(content, 'scrollTop', { value: scrollTop })
  el.append(header, content)
  document.body.append(el)
  const onClose = vi.fn()
  const scope = effectScope()
  const state = scope.run(() => useSwipeToClose(ref(el), onClose, { scroller: ref(content), media: 'all' }))!
  const touch = (type: string, y: number, at = 0, target: HTMLElement = content) => {
    const e = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent
    const touches = type === 'touchend' ? [] : [{ clientX: 100, clientY: y }]
    Object.defineProperty(e, 'touches', { value: touches })
    Object.defineProperty(e, 'timeStamp', { value: at })
    target.dispatchEvent(e)
    return e
  }
  return { el, header, onClose, state, touch, scope }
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

  it('starts from the fixed header even while the content is scrolled down', async () => {
    const { header, onClose, touch } = sheet(40)
    await nextTick()
    touch('touchstart', 100, 0, header)
    expect(touch('touchmove', 300, 10, header).defaultPrevented).toBe(true)
    touch('touchend', 300, 20, header)
    expect(onClose).toHaveBeenCalledOnce()
  })
})
