export type WheelGestureLike = {
  deltaX: number
  deltaY: number
  deltaMode: number
  ctrlKey?: boolean
  metaKey?: boolean
}

export type WheelGestureType = 'zoom' | 'pan'

export function classifyWheelGesture(
  event: WheelGestureLike,
): WheelGestureType {
  if (event.ctrlKey || event.metaKey) return 'zoom'
  return 'pan'
}

export function normalizeWheelDelta(
  delta: number,
  deltaMode: number,
  pageSizePx: number,
): number {
  if (deltaMode === 1) return delta * 16
  if (deltaMode === 2) return delta * Math.max(1, pageSizePx)
  return delta
}

export const CANVAS_GESTURE_SURFACE_SELECTOR = '[data-canvas-gesture-surface]'

export const CANVAS_CONTROL_SELECTOR =
  'button, a, input, textarea, select, [contenteditable=true], [role=menu], [role=menuitem], [role=dialog], [role=alertdialog]'

function closestMatch(
  target: EventTarget | null,
  selector: string,
): Element | null {
  if (!(target instanceof Element)) return null
  return target.closest(selector)
}

export function isCanvasGestureSurface(target: EventTarget | null): boolean {
  return closestMatch(target, CANVAS_GESTURE_SURFACE_SELECTOR) !== null
}

export function isCanvasControlTarget(target: EventTarget | null): boolean {
  if (isCanvasGestureSurface(target)) return false
  return closestMatch(target, CANVAS_CONTROL_SELECTOR) !== null
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable ||
    Boolean(target.closest('[role="dialog"], [role="alertdialog"]'))
  )
}
