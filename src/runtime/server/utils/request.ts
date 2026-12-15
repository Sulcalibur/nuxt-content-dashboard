import { createError, getRequestHost, getRequestIP } from 'h3'
import type { H3Event } from 'h3'

/**
 * Attempt timestamps per key. In-memory on purpose: the dashboard is a
 * single-process admin tool, and a restart simply clears the counters.
 */
const attempts = new Map<string, number[]>()

/** Records an attempt and returns false once `limit` were made within `windowMs`. */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now()
  const recent = (attempts.get(key) ?? []).filter((time) => now - time < windowMs)
  if (recent.length >= limit) {
    attempts.set(key, recent)
    return false
  }
  recent.push(now)
  attempts.set(key, recent)
  return true
}

/** Test helper: forget every recorded attempt. */
export function resetRateLimits(): void {
  attempts.clear()
}

/** A stable key for the caller, for rate limiting. */
export function requestKey(event: H3Event): string {
  return getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
}

/**
 * Rejects browser requests from another origin.
 *
 * The session cookie is SameSite=Lax, which already blocks cross-site writes;
 * this is defence in depth for hosts that relax it or for clients replaying
 * cookies. Non-browser clients (curl, scripts) send no Origin and pass.
 */
export function assertSameOrigin(event: H3Event): void {
  const origin = event.headers.get('origin')
  if (!origin) return
  let host: string
  try {
    host = new URL(origin).host
  } catch {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'Invalid Origin header.',
    })
  }
  if (host !== getRequestHost(event)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'Cross-origin request refused.',
    })
  }
}
