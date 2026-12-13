import { createError, defineEventHandler, readValidatedBody } from 'h3'
import {
  dashboardPasswordConfigured,
  dashboardPasswordMatches,
  dashboardSetSessionCookie,
} from '../utils/auth'

export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, (value) => {
    if (
      !value ||
      typeof value !== 'object' ||
      typeof (value as Record<string, unknown>).password !== 'string'
    ) {
      throw new TypeError('A password is required.')
    }
    return { password: (value as { password: string }).password }
  })

  if (!dashboardPasswordConfigured()) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Dashboard password is not configured',
      message:
        'Set NUXT_CONTENT_DASHBOARD_PASSWORD (or the module password option) before signing in.',
    })
  }

  if (!dashboardPasswordMatches(body.password)) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Invalid password',
      message: 'The password is incorrect.',
    })
  }

  dashboardSetSessionCookie(event)
  return { authenticated: true }
})
