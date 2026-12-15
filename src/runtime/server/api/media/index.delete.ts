import { createError, defineEventHandler, getQuery } from 'h3'
import { unlink } from 'node:fs/promises'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import {
  contentDocumentExists,
  safeMediaPath,
  toContentPath,
} from '../../utils/documents'
import { commitContentChange } from '../../utils/git'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, gitPush, deployHookUrl } = useRuntimeConfig().contentDashboard

  const filePath = safeMediaPath(contentDir, String(getQuery(event).path ?? ''))
  if (!(await contentDocumentExists(filePath))) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Not Found',
      message: 'No media file exists at that path.',
    })
  }

  await unlink(filePath)
  const relativePath = toContentPath(contentDir, filePath)
  const gitResult = await commitContentChange({
    contentDir,
    filePath,
    message: `content: delete media ${relativePath}`,
    gitPush,
    deployHookUrl,
  })

  return { deleted: true, ...gitResult }
})
