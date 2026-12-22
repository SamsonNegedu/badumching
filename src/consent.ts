/** Where Supabase sends the browser when an app (Claude, Codex) asks to use the planner. */
export const CONSENT_PATH = '/oauth/consent'
const PENDING = 'badumching:consent'
/** An authorization request is only good for a few minutes. */
const PENDING_FOR = 10 * 60_000

/** Keep a request across the sign-in email, whose link opens the app's front page. */
export function rememberConsent(id: string, now = Date.now()) {
  localStorage.setItem(PENDING, JSON.stringify({ id, at: now }))
}

export const forgetConsent = () => localStorage.removeItem(PENDING)

export function pendingConsent(now = Date.now()): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(PENDING) ?? 'null') as { id: string; at: number } | null
    return saved && now - saved.at < PENDING_FOR ? saved.id : null
  } catch {
    return null
  }
}

export const consentUrl = (id: string) => `${CONSENT_PATH}?authorization_id=${encodeURIComponent(id)}`
