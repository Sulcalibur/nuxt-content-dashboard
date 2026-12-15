import { join } from 'node:path'
import { createError, defineEventHandler, readMultipartFormData } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import { commitContentChange, noGitChange } from '../../utils/git'
import { isSvgPath } from '../../utils/links'
import {
  mediaExists,
  resolveMediaDestination,
  uploadMedia,
} from '../../utils/media'
import { dashboardMedia } from '../../utils/media-options'
import { sanitizeMediaName, uniqueMediaPath } from '../../utils/media-path'
import { UnsafePathError, normalizeMediaPath } from '../../utils/path-safety'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const mediaOptions = dashboardMedia()
  const { gitPush, deployHookUrl } = useRuntimeConfig().contentDashboard

  const parts = await readMultipartFormData(event)
  const file = parts?.find((part) => part.name === 'file' && part.filename)
  if (!file?.filename) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Attach a file in the "file" field.',
    })
  }

  const field = (name: string): string =>
    parts?.find((part) => part.name === name)?.data?.toString('utf8') ?? ''
  const destination = resolveMediaDestination(
    mediaOptions,
    field('destination') || undefined,
  )
  const directory = field('directory').replace(/^\/+|\/+$/g, '')

  // Uploads are capped independently of the destination's free space.
  const { maxSize, svg } = mediaOptions
  if (file.data.length > maxSize) {
    throw createError({
      statusCode: 413,
      statusMessage: 'Payload Too Large',
      message: `Media files are limited to ${Math.round(maxSize / 1024 / 1024)} MB.`,
    })
  }

  // Validate before looking for a free name: the directory comes from the
  // client, and only the file name is changed afterwards.
  let path: string
  try {
    path = normalizeMediaPath(
      [directory, sanitizeMediaName(file.filename)].filter(Boolean).join('/'),
    )
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: error.message,
    })
  }

  // An SVG is served from the site's own origin and can carry scripts.
  if (svg === 'block' && isSvgPath(path)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message:
        'SVG uploads are turned off. Set contentDashboard.media.svg to "allow" to accept them.',
    })
  }

  const uniquePath = await uniqueMediaPath(path, (candidate) =>
    mediaExists(destination, candidate),
  )
  const uploaded = await uploadMedia(destination, {
    path: uniquePath,
    data: file.data,
  })

  // Object storage is not in the repository, so only local destinations commit.
  const gitResult =
    destination.driver === 'local' && destination.git
      ? await commitContentChange({
          contentDir: destination.dir,
          filePath: join(destination.dir, uniquePath),
          message: `content: upload ${uniquePath}`,
          gitPush,
          deployHookUrl,
        })
      : noGitChange()

  return {
    saved: true,
    destination: destination.id,
    path: uploaded.path,
    url: uploaded.url,
    size: uploaded.size,
    ...gitResult,
  }
})
