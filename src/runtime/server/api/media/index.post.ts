import { createError, defineEventHandler, readMultipartFormData } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import {
  safeMediaPath,
  toContentPath,
  writeContentMedia,
} from '../../utils/documents'
import { commitContentChange } from '../../utils/git'

/** Uploads are capped independently of the content directory's disk space. */
const MAX_MEDIA_SIZE = 10 * 1024 * 1024

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, gitPush, deployHookUrl } = useRuntimeConfig().contentDashboard

  const parts = await readMultipartFormData(event)
  const file = parts?.find((part) => part.name === 'file' && part.filename)
  if (!file?.filename) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Attach a file in the "file" field.',
    })
  }
  if (file.data.length > MAX_MEDIA_SIZE) {
    throw createError({
      statusCode: 413,
      statusMessage: 'Payload Too Large',
      message: 'Media files are limited to 10 MB.',
    })
  }

  const directory = (parts?.find((part) => part.name === 'directory')?.data ?? '')
    .toString('utf8')
    .replace(/^\/+|\/+$/g, '')
  // A client filename may carry a path; keep only its last segment.
  const name = file.filename.split(/[\\/]/).filter(Boolean).at(-1) ?? ''
  const filePath = safeMediaPath(
    contentDir,
    [directory, name].filter(Boolean).join('/'),
  )

  await writeContentMedia(filePath, file.data)
  const relativePath = toContentPath(contentDir, filePath)
  const gitResult = await commitContentChange({
    contentDir,
    filePath,
    message: `content: upload ${relativePath}`,
    gitPush,
    deployHookUrl,
  })

  return { saved: true, path: relativePath, size: file.data.length, ...gitResult }
})
