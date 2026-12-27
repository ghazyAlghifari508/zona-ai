const FAILURE_THRESHOLD = 2
const COOLDOWN_MS = 5 * 60 * 1000
const MAX_TRACKED_MODELS = 200

type ProviderHealthEntry = { failures: number; cooldownUntil: number }

const health = new Map<string, ProviderHealthEntry>()

function pruneExpired(now: number) {
  if (health.size <= MAX_TRACKED_MODELS) return
  for (const [modelId, entry] of health) {
    if (entry.cooldownUntil <= now) health.delete(modelId)
    if (health.size <= MAX_TRACKED_MODELS) return
  }
}

export function recordModelFailure(routerModelId: string, now = Date.now()) {
  const entry = health.get(routerModelId)
  const failures = (entry?.failures ?? 0) + 1
  health.set(routerModelId, {
    failures,
    cooldownUntil:
      failures >= FAILURE_THRESHOLD
        ? now + COOLDOWN_MS
        : (entry?.cooldownUntil ?? 0),
  })
  pruneExpired(now)
}

export function recordModelSuccess(routerModelId: string) {
  health.delete(routerModelId)
}

export function isModelCoolingDown(routerModelId: string, now = Date.now()) {
  const entry = health.get(routerModelId)
  return entry !== undefined && entry.cooldownUntil > now
}

export function resetProviderHealth() {
  health.clear()
}
