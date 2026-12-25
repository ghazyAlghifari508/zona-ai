import type { AnimationOverride, AnimationProps } from './visual-schema'

export type AnimationState = {
  index: number
  playing: boolean
}

export type AnimationFrame = {
  index: number
  label: string | undefined
  active: ReadonlySet<string>
  overrides: Record<string, AnimationOverride>
}

export function createAnimationState(
  animation: AnimationProps,
  reducedMotion: boolean,
): AnimationState {
  return {
    index: 0,
    playing: !reducedMotion && animation.autoPlay === true,
  }
}

export function goToAnimationStep(
  state: AnimationState,
  index: number,
  total: number,
): AnimationState {
  const bounded = Math.min(Math.max(index, 0), Math.max(total - 1, 0))
  return { ...state, index: bounded }
}

export function nextAnimationStep(
  state: AnimationState,
  total: number,
  loop: boolean,
): AnimationState {
  if (state.index >= total - 1) {
    return loop
      ? { ...state, index: 0 }
      : { ...state, index: total - 1, playing: false }
  }
  return { ...state, index: state.index + 1 }
}

export function previousAnimationStep(
  state: AnimationState,
  total: number,
): AnimationState {
  return {
    ...state,
    index: Math.min(Math.max(state.index - 1, 0), Math.max(total - 1, 0)),
  }
}

export function resetAnimation(state: AnimationState): AnimationState {
  return { ...state, index: 0, playing: false }
}

export function resolveAnimationFrame(
  animation: AnimationProps,
  index: number,
): AnimationFrame {
  const step =
    animation.steps[Math.min(Math.max(index, 0), animation.steps.length - 1)]
  const overrides: Record<string, AnimationOverride> = {}
  const active = new Set(step?.active ?? [])
  for (const id of active) {
    overrides[id] = {
      opacity: 1,
      stroke: 'var(--notion-blue)',
      strokeWidth: 2.5,
      ...(step?.overrides?.[id] ?? {}),
    }
  }
  for (const [id, override] of Object.entries(step?.overrides ?? {})) {
    overrides[id] = { ...(overrides[id] ?? {}), ...override }
  }
  return {
    index: Math.min(Math.max(index, 0), animation.steps.length - 1),
    label: step?.label,
    active,
    overrides,
  }
}
