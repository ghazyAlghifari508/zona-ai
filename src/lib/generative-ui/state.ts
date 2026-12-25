import {
  type CalcValue,
  type DerivedEvaluation,
  evaluateCalcDerived,
  formatCalcNumber,
} from './calc'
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

export function evaluateGenerativeUiDerived(
  spec: GenerativeUiSpec,
  state: GenerativeUiState,
): DerivedEvaluation {
  return evaluateCalcDerived(spec.derived, state)
}

function formatDerivedValue(value: CalcValue): string {
  if (typeof value === 'number') {
    return formatCalcNumber(value, { style: 'number' })
  }
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak'
  return value
}

export function resolveGenerativeUiText(
  value: GenerativeUiTextValue | undefined,
  state: GenerativeUiState,
  derived?: DerivedEvaluation,
): string {
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  if ('state' in value) return String(state[value.state] ?? '')
  const result = derived?.values[value.derived]
  if (result === undefined) return '—'
  return formatDerivedValue(result)
}

export function matchesGenerativeUiCondition(
  condition: GenerativeUiVisibility | undefined,
  state: GenerativeUiState,
): boolean {
  if (!condition) return false
  if ('equals' in condition) return state[condition.state] === condition.equals
  return state[condition.state] !== condition.notEquals
}

export function isGenerativeUiNodeVisible(
  visible: GenerativeUiVisibility | undefined,
  state: GenerativeUiState,
): boolean {
  if (!visible) return true
  return matchesGenerativeUiCondition(visible, state)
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
  if (!Object.hasOwn(initial, action.path)) {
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
