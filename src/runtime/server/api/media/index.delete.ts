import { join } from 'node:path'
import { createError, defineEventHandler, getQuery } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import { noGitChange, removeContentFile } from '../../utils/git'
import {
  deleteMedia,
  mediaExists,
  resolveMediaDestination,
  safeMediaPath,
} from '../../utils/media'
import { dashboardMedia } from '../../utils/media-options'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const mediaOptions = dashboardMedia()
  const { gitPush, deployHookUrl } = useRuntimeConfig().contentDashboard

  const query = getQuery(event)
  const destination = resolveMediaDestination(mediaOptions, query.destination)
  const path = safeMediaPath(destination, query.path)

  if (!(await mediaExists(destination, path))) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Not Found',
      message: 'No media file exists at that path.',
    })
  }

  await deleteMedia(destination, path)

  const gitResult =
    destination.driver === 'local' && destination.git
      ? await removeContentFile({
          contentDir: destination.dir,
          filePath: join(destination.dir, path),
          message: `content: delete media ${path}`,
          gitPush,
          deployHookUrl,
        })
      : noGitChange()

  return { deleted: true, destination: destination.id, path, ...gitResult }
})
