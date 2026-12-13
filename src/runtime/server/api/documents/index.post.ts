import { createError, defineEventHandler, readValidatedBody } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import {
  contentDocumentExists,
  safeDocumentPath,
  toContentPath,
  writeContentDocument,
} from '../../utils/documents'
import { commitContentChange } from '../../utils/git'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, gitPush, deployHookUrl } = useRuntimeConfig().contentDashboard

  const body = await readValidatedBody(event, (value) => {
    if (!value || typeof value !== 'object') {
      throw new TypeError('A document path and content are required.')
    }
    const { path, content } = value as Record<string, unknown>
    if (typeof path !== 'string' || !path) {
      throw new TypeError('A document path is required.')
    }
    if (typeof content !== 'string') {
      throw new TypeError('A content string is required.')
    }
    return { path, content }
  })

  const filePath = safeDocumentPath(contentDir, body.path)
  if (await contentDocumentExists(filePath)) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Conflict',
      message: 'A document already exists at that path.',
    })
  }

  await writeContentDocument(filePath, body.content)

  const gitResult = await commitContentChange({
    contentDir,
    filePath,
    message: `content: create ${toContentPath(contentDir, filePath)}`,
    gitPush,
    deployHookUrl,
  })

  return { saved: true, ...gitResult }
})
