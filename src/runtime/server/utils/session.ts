import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

export interface SessionPayload {
  /** Expiry as an epoch timestamp in milliseconds. */
  exp: number
}

/** Session lifetime in seconds (7 days), also used as the cookie maxAge. */
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7

const PART_SEPARATOR = '.'

function toBase64Url(value: string): string {
  return Buffer.from(value).toString('base64url')
}

function sign(value: string, secret: string): string {
  return createHmac('sha256', secret).update(value).digest('base64url')
}

/**
 * Compares two strings without leaking their content through timing. Both
 * inputs are hashed first so the comparison always runs over equal-length
 * buffers, whatever the input lengths.
 */
export function timingSafeStringEqual(a: string, b: string): boolean {
  const left = createHash('sha256').update(a).digest()
  const right = createHash('sha256').update(b).digest()
  return timingSafeEqual(left, right)
}

export function signSession(payload: SessionPayload, secret: string): string {
  const body = toBase64Url(JSON.stringify(payload))
  return `${body}${PART_SEPARATOR}${sign(body, secret)}`
}

/**
 * Returns the payload of a valid, unexpired token, or null when the token is
 * missing, malformed, tampered with or expired.
 */
export function verifySession(
  token: string | null | undefined,
  secret: string,
  now = Date.now(),
): SessionPayload | null {
  if (!token || !secret) return null

  const separator = token.lastIndexOf(PART_SEPARATOR)
  if (separator <= 0 || separator === token.length - 1) return null

  const body = token.slice(0, separator)
  const signature = token.slice(separator + 1)
  if (!timingSafeStringEqual(signature, sign(body, secret))) return null

  try {
    const payload: unknown = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    )
    if (!payload || typeof payload !== 'object') return null
    const { exp } = payload as Partial<SessionPayload>
    if (typeof exp !== 'number' || !Number.isFinite(exp) || exp <= now) {
      return null
    }
    return { exp }
  } catch {
    return null
  }
}

/**
 * Derives a stable secret from the dashboard password so local development
 * only needs NUXT_CONTENT_DASHBOARD_PASSWORD. Production should set
 * NUXT_CONTENT_DASHBOARD_SESSION_SECRET explicitly.
 */
export function deriveSessionSecret(password: string): string {
  return createHash('sha256')
    .update(`${password}:nuxt-content-dashboard`)
    .digest('hex')
}
