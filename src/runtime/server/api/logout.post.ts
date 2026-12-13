import { defineEventHandler } from 'h3'
import { dashboardClearSessionCookie } from '../utils/auth'

export default defineEventHandler((event) => {
  dashboardClearSessionCookie(event)
  return { authenticated: false }
})
