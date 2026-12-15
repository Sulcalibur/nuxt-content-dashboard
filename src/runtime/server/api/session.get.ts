import { defineEventHandler } from 'h3'
import { dashboardSessionValid } from '../utils/auth'

// Public on purpose: the admin UI calls this before it knows whether the
// visitor is signed in, so it answers `{ authenticated: false }` rather than 401.
export default defineEventHandler((event) => {
  return { authenticated: dashboardSessionValid(event) }
})
