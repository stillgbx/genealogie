import { ref, type Ref } from 'vue'
import { useEventListener } from '@vueuse/core'

export const MIN_ZOOM = 0.15
export const MAX_ZOOM = 2.5
/** A press that moves less than this stays a click. */
const DRAG_THRESHOLD = 4

/** Where a point of the screen stays put while the scale changes by `factor`. */
export function zoomAround(view: { x: number; y: number; k: number }, px: number, py: number, factor: number) {
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.k * factor))
  const ratio = k / view.k
  return { x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio, k }
}

/**
 * Pan (drag, arrow keys) and zoom (wheel, pinch, +/-) of a surface inside `viewport`. The caller
 * applies `translate(x, y) scale(k)` with `transform-origin: 0 0` to the surface.
 */
export function usePanZoom(viewport: Ref<HTMLElement | null>) {
  const x = ref(0)
  const y = ref(0)
  const k = ref(1)
  const dragging = ref(false)

  const pointers = new Map<number, { x: number; y: number }>()
  let travelled = 0

  const set = (v: { x: number; y: number; k: number }) => { x.value = v.x; y.value = v.y; k.value = v.k }
  const local = (e: { clientX: number; clientY: number }) => {
    const r = viewport.value!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const zoomAt = (px: number, py: number, factor: number) => set(zoomAround({ x: x.value, y: y.value, k: k.value }, px, py, factor))
  const zoomBy = (factor: number) => {
    const el = viewport.value
    if (el) zoomAt(el.clientWidth / 2, el.clientHeight / 2, factor)
  }

  useEventListener(viewport, 'pointerdown', (e: PointerEvent) => {
    if (e.button !== 0) return
    pointers.set(e.pointerId, local(e))
    travelled = 0
  })
  useEventListener(viewport, 'pointermove', (e: PointerEvent) => {
    const prev = pointers.get(e.pointerId)
    if (!prev) return
    const now = local(e)
    if (pointers.size === 1) {
      travelled += Math.hypot(now.x - prev.x, now.y - prev.y)
      // Captured only once it is a drag: until then a press on a card must remain a click on it.
      if (!dragging.value && travelled > DRAG_THRESHOLD) {
        dragging.value = true
        viewport.value?.setPointerCapture(e.pointerId)
      }
      if (dragging.value) { x.value += now.x - prev.x; y.value += now.y - prev.y }
    } else if (pointers.size === 2) {
      const other = [...pointers].find(([id]) => id !== e.pointerId)![1]
      const before = Math.hypot(prev.x - other.x, prev.y - other.y)
      const after = Math.hypot(now.x - other.x, now.y - other.y)
      dragging.value = true
      x.value += (now.x - prev.x) / 2
      y.value += (now.y - prev.y) / 2
      if (before > 0) zoomAt((now.x + other.x) / 2, (now.y + other.y) / 2, after / before)
    }
    pointers.set(e.pointerId, now)
  })
  const release = (e: PointerEvent) => {
    pointers.delete(e.pointerId)
    if (!pointers.size) dragging.value = false
  }
  useEventListener(viewport, 'pointerup', release)
  useEventListener(viewport, 'pointercancel', release)

  useEventListener(viewport, 'wheel', (e: WheelEvent) => {
    e.preventDefault()
    const p = local(e)
    // ctrlKey: a trackpad pinch, whose deltas are much smaller than a wheel notch.
    zoomAt(p.x, p.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)))
  }, { passive: false })

  useEventListener(viewport, 'keydown', (e: KeyboardEvent) => {
    const step = 80
    const moves: Record<string, () => void> = {
      ArrowLeft: () => { x.value += step },
      ArrowRight: () => { x.value -= step },
      ArrowUp: () => { y.value += step },
      ArrowDown: () => { y.value -= step },
      '+': () => zoomBy(1.25),
      '=': () => zoomBy(1.25),
      '-': () => zoomBy(0.8),
    }
    const move = moves[e.key]
    if (!move || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    move()
  })

  /** Shows a `width` × `height` surface whole, never enlarged beyond 1:1. */
  function fit(width: number, height: number) {
    const el = viewport.value
    if (!el || !width || !height) return
    const scale = Math.max(MIN_ZOOM, Math.min(el.clientWidth / width, el.clientHeight / height, 1))
    set({ k: scale, x: (el.clientWidth - width * scale) / 2, y: (el.clientHeight - height * scale) / 2 })
  }
  /** Brings a point of the surface to the centre of the viewport, at the current or the given scale. */
  function centerOn(cx: number, cy: number, scale = k.value) {
    const el = viewport.value
    if (!el) return
    set({ k: scale, x: el.clientWidth / 2 - cx * scale, y: el.clientHeight / 2 - cy * scale })
  }
  /** Whether a rectangle of the surface is entirely visible. */
  function shows(left: number, top: number, width: number, height: number): boolean {
    const el = viewport.value
    if (!el) return false
    const sx = left * k.value + x.value
    const sy = top * k.value + y.value
    return sx >= 0 && sy >= 0 && sx + width * k.value <= el.clientWidth && sy + height * k.value <= el.clientHeight
  }

  return { x, y, k, dragging, zoomBy, fit, centerOn, shows }
}
