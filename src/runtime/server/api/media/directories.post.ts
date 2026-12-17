import { createError, defineEventHandler, readBody } from 'h3'
import { dashboardRequireSession } from '../../utils/auth'
import {
  createMediaDirectory,
  resolveMediaDestination,
} from '../../utils/media'
import { dashboardMedia } from '../../utils/media-options'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const body = (await readBody<{ destination?: unknown; directory?: unknown }>(
    event,
  )) ?? {}
  if (typeof body.directory !== 'string' || !body.directory.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'A folder name is required.',
    })
  }

  const destination = resolveMediaDestination(
    dashboardMedia(),
    body.destination,
  )
  const directory = await createMediaDirectory(destination, body.directory)

  return {
    created: true,
    destination: destination.id,
    directory,
  }
})
