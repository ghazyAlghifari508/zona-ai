import { useSyncExternalStore } from 'react'
import { isSkillEnabled, resolveEnabledSkillId } from './skill-availability'
import { SKILL_IDS } from './skills'

export const DEFAULT_SKILL_PREFERENCE_KEY = 'zona-ai:default-skill'
export const SKILL_PREFERENCE_KEY = DEFAULT_SKILL_PREFERENCE_KEY

export const DEFAULT_SKILL_ID = 'none'

let currentSkillPreference = DEFAULT_SKILL_ID
let initialized = false
let pendingResetNotice = false
const listeners = new Set<() => void>()

function normalizeSkillId(raw: string): string {
  const trimmed = raw.trim()
  if (!(SKILL_IDS as readonly string[]).includes(trimmed)) {
    return DEFAULT_SKILL_ID
  }
  return resolveEnabledSkillId(trimmed)
}

function initPreference(): void {
  if (initialized || typeof window === 'undefined') return
  try {
    const saved =
      localStorage.getItem(DEFAULT_SKILL_PREFERENCE_KEY) ||
      localStorage.getItem('zona-ai:selected-skill')
    if (saved && typeof saved === 'string') {
      const normalized = normalizeSkillId(saved)
      if (normalized !== saved && !isSkillEnabled(saved)) {
        pendingResetNotice = true
        try {
          localStorage.setItem(DEFAULT_SKILL_PREFERENCE_KEY, normalized)
        } catch {}
      }
      currentSkillPreference = normalized
    }
  } catch {}
  initialized = true
}

export function getDefaultSkillPreference(): string {
  initPreference()
  return currentSkillPreference
}

export function setDefaultSkillPreference(skillId: string): void {
  const normalized = normalizeSkillId(skillId) || DEFAULT_SKILL_ID
  currentSkillPreference = normalized
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(DEFAULT_SKILL_PREFERENCE_KEY, normalized)
    } catch {}
  }
  listeners.forEach((listener) => {
    try {
      listener()
    } catch {}
  })
}

export function subscribeSkillPreference(callback: () => void): () => void {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}

export function resetDefaultSkillPreferenceForTesting(): void {
  currentSkillPreference = DEFAULT_SKILL_ID
  initialized = false
  pendingResetNotice = false
  listeners.clear()
}

export function consumeSkillResetNotice(): boolean {
  const value = pendingResetNotice
  pendingResetNotice = false
  return value
}

export function useDefaultSkill(): [string, (skillId: string) => void] {
  const skillId = useSyncExternalStore(
    subscribeSkillPreference,
    getDefaultSkillPreference,
    () => DEFAULT_SKILL_ID,
  )
  return [skillId, setDefaultSkillPreference]
}

export const getSelectedSkillPreference = getDefaultSkillPreference
export const setSelectedSkillPreference = setDefaultSkillPreference
export const resetSkillPreferenceForTesting =
  resetDefaultSkillPreferenceForTesting
export const useSelectedSkill = useDefaultSkill
