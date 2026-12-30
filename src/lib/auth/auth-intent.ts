const AUTH_ATTEMPT_KEY = 'zona-ai:auth-attempt'

export function beginAuthAttempt(): void {
  try {
    window.sessionStorage.setItem(AUTH_ATTEMPT_KEY, 'pending')
  } catch {
    return
  }
}

export function clearAuthAttempt(): void {
  try {
    window.sessionStorage.removeItem(AUTH_ATTEMPT_KEY)
  } catch {
    return
  }
}

export function consumeAuthAttempt(): boolean {
  try {
    const pending =
      window.sessionStorage.getItem(AUTH_ATTEMPT_KEY) === 'pending'
    window.sessionStorage.removeItem(AUTH_ATTEMPT_KEY)
    return pending
  } catch {
    return false
  }
}
