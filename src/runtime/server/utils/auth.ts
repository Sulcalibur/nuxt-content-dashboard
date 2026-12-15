import { createError, deleteCookie, getCookie, setCookie } from 'h3'
import type { H3Event } from 'h3'
import { assertSameOrigin } from './request'
import { useRuntimeConfig } from '#imports'
import {
  deriveSessionSecret,
  signSession,
  timingSafeStringEqual,
  verifySession,
  SESSION_MAX_AGE,
} from './session'

export const DASHBOARD_SESSION_COOKIE = 'nuxt-content-dashboard'

export function dashboardConfig() {
  return useRuntimeConfig().contentDashboard
}

/**
 * The configured secret, or one derived from the password so local
 * development works with NUXT_CONTENT_DASHBOARD_PASSWORD alone.
 */
export function dashboardSessionSecret(): string {
  const config = dashboardConfig()
  if (config.sessionSecret) return config.sessionSecret
  return config.password ? deriveSessionSecret(config.password) : ''
}

export function dashboardPasswordConfigured(): boolean {
  return Boolean(dashboardConfig().password)
}

export function dashboardPasswordMatches(candidate: string): boolean {
  const password = dashboardConfig().password
  if (!password) return false
  return timingSafeStringEqual(candidate, password)
}

export function dashboardSessionValid(event: H3Event): boolean {
  const token = getCookie(event, DASHBOARD_SESSION_COOKIE)
  return verifySession(token, dashboardSessionSecret()) !== null
}

/** Rejects the request with a 401 unless it carries a valid session cookie. */
export function dashboardRequireSession(event: H3Event): void {
  if (!dashboardSessionValid(event)) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'Sign in to the content dashboard first.',
    })
  }
  // Writes must also come from the dashboard's own origin (defence in depth
  // on top of the SameSite=Lax session cookie).
  if (event.method !== 'GET' && event.method !== 'HEAD') {
    assertSameOrigin(event)
  }
}

export function dashboardSetSessionCookie(event: H3Event): void {
  const token = signSession(
    { exp: Date.now() + SESSION_MAX_AGE * 1000 },
    dashboardSessionSecret(),
  )
  setCookie(event, DASHBOARD_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE,
  })
}

export function dashboardClearSessionCookie(event: H3Event): void {
  deleteCookie(event, DASHBOARD_SESSION_COOKIE, { path: '/' })
}
