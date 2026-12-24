import {
  GENERATIVE_UI_LIMITS,
  type GenerativeUiAction,
  type GenerativeUiSpec,
  type GenerativeUiStateValue,
  type GenerativeUiTextValue,
  type GenerativeUiVisibility,
} from './schema'

export type GenerativeUiState = Record<string, GenerativeUiStateValue>

export function createGenerativeUiState(
  spec: GenerativeUiSpec,
): GenerativeUiState {
  return { ...(spec.initialState ?? {}) }
}

export function resolveGenerativeUiText(
  value: GenerativeUiTextValue | undefined,
  state: GenerativeUiState,
): string {
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  return String(state[value.state] ?? '')
}

export function isGenerativeUiNodeVisible(
  visible: GenerativeUiVisibility | undefined,
  state: GenerativeUiState,
): boolean {
  if (!visible) return true
  if ('equals' in visible) return state[visible.state] === visible.equals
  return state[visible.state] !== visible.notEquals
}

export type GenerativeUiActionOutcome = {
  state: GenerativeUiState
  changed: boolean
}

export function applyGenerativeUiAction(
  spec: GenerativeUiSpec,
  state: GenerativeUiState,
  action: GenerativeUiAction,
): GenerativeUiActionOutcome {
  if (action.type === 'resetState') {
    return { state: createGenerativeUiState(spec), changed: true }
  }
  if (action.type === 'copyText') {
    return { state, changed: false }
  }
  const initial = spec.initialState ?? {}
  if (!(action.path in initial)) {
    return { state, changed: false }
  }
  if (action.type === 'toggleState') {
    if (typeof initial[action.path] !== 'boolean') {
      return { state, changed: false }
    }
    return {
      state: { ...state, [action.path]: !state[action.path] },
      changed: true,
    }
  }
  if (typeof initial[action.path] !== typeof action.value) {
    return { state, changed: false }
  }
  if (state[action.path] === action.value) {
    return { state, changed: false }
  }
  return {
    state: { ...state, [action.path]: action.value },
    changed: true,
  }
}

export function acceptGenerativeUiUpdate(
  recentUpdates: number[],
  now: number,
): boolean {
  const cutoff = now - 1000
  while (recentUpdates.length > 0 && recentUpdates[0] <= cutoff) {
    recentUpdates.shift()
  }
  if (recentUpdates.length >= GENERATIVE_UI_LIMITS.maxStateUpdatesPerSecond) {
    return false
  }
  recentUpdates.push(now)
  return true
}
