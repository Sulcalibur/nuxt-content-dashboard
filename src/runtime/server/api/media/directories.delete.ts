import { createError, defineEventHandler, getQuery } from 'h3'
import { dashboardRequireSession } from '../../utils/auth'
import {
  deleteMediaDirectory,
  resolveMediaDestination,
} from '../../utils/media'
import { dashboardMedia } from '../../utils/media-options'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const query = getQuery(event)
  if (typeof query.directory !== 'string' || !query.directory.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'A folder path is required.',
    })
  }

  const destination = resolveMediaDestination(
    dashboardMedia(),
    query.destination,
  )
  const directory = await deleteMediaDirectory(destination, query.directory)

  return {
    deleted: true,
    destination: destination.id,
    directory,
  }
})
