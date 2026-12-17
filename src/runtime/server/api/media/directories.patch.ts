import { createError, defineEventHandler, readBody } from 'h3'
import { dashboardRequireSession } from '../../utils/auth'
import {
  renameMediaDirectory,
  resolveMediaDestination,
} from '../../utils/media'
import { dashboardMedia } from '../../utils/media-options'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const body =
    (await readBody<{
      destination?: unknown
      from?: unknown
      to?: unknown
    }>(event)) ?? {}

  if (typeof body.from !== 'string' || !body.from.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'The current folder path is required.',
    })
  }
  if (typeof body.to !== 'string' || !body.to.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'A new folder name is required.',
    })
  }

  const destination = resolveMediaDestination(
    dashboardMedia(),
    body.destination,
  )
  const renamed = await renameMediaDirectory(destination, body.from, body.to)

  return {
    renamed: true,
    destination: destination.id,
    ...renamed,
  }
})
