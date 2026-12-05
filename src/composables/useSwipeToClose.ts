import { useEventListener } from '@vueuse/core'
import { ref, type Ref } from 'vue'

/** Below this many pixels the gesture is not yet a swipe: a tap or a scroll stays what it is. */
const START = 8
/** Pulled down this far, or fast enough, the sheet closes; otherwise it springs back. */
const CLOSE_AT = 90
const FLICK = 0.6 // px/ms

/**
 * A bottom sheet closed by a swipe down, on a small screen (`media`). The swipe starts only when
 * its content is scrolled to the top, so that a swipe within it still scrolls. Touch events, not
 * pointer events: the browser would take the gesture for a scroll and cancel the pointer; a touch
 * move can be kept from scrolling. `offset` is how far the sheet follows the finger.
 */
export function useSwipeToClose(el: Ref<HTMLElement | null>, onClose: () => void, media = '(width < 760px)') {
  const offset = ref(0)
  const dragging = ref(false)
  let start: { x: number; y: number; at: number } | null = null
  let last = { y: 0, at: 0 }

  useEventListener(el, 'touchstart', (e: TouchEvent) => {
    const touch = e.touches[0]
    start = e.touches.length === 1 && touch && (el.value?.scrollTop ?? 1) <= 0 && matchMedia(media).matches
      ? { x: touch.clientX, y: touch.clientY, at: e.timeStamp }
      : null
  }, { passive: true })

  useEventListener(el, 'touchmove', (e: TouchEvent) => {
    const touch = e.touches[0]
    if (!start || !touch) return
    const dy = touch.clientY - start.y
    if (!dragging.value) {
      // Up, or sideways first: a scroll or nothing, not this swipe.
      if (dy < 0 || Math.abs(touch.clientX - start.x) > Math.abs(dy)) {
        if (Math.hypot(touch.clientX - start.x, dy) > START) start = null
        return
      }
      if (dy < START) return
      dragging.value = true
    }
    e.preventDefault()
    last = { y: touch.clientY, at: e.timeStamp }
    offset.value = Math.max(0, dy)
  }, { passive: false })

  const end = (e: TouchEvent) => {
    if (!start) return
    if (dragging.value) {
      const speed = (last.y - start.y) / Math.max(last.at - start.at, 1)
      dragging.value = false
      if (offset.value > CLOSE_AT || (offset.value > START * 3 && speed > FLICK && e.type === 'touchend')) onClose()
      else offset.value = 0
    }
    start = null
  }
  useEventListener(el, 'touchend', end)
  useEventListener(el, 'touchcancel', end)

  return { offset, dragging }
}
