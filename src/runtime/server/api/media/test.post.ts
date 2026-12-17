import { defineEventHandler, readBody } from 'h3'
import { dashboardRequireSession } from '../../utils/auth'
import { resolveMediaDestination, testMediaDestination } from '../../utils/media'
import { dashboardMedia } from '../../utils/media-options'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const body = (await readBody<{ destination?: string }>(event)) ?? {}
  const destination = resolveMediaDestination(dashboardMedia(), body.destination)
  return await testMediaDestination(destination)
})
