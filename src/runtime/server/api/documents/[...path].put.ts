import { createError, defineEventHandler, readValidatedBody } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import {
  contentDocumentExists,
  documentPathParam,
  readContentDocument,
  safeDocumentPath,
  toContentPath,
  writeContentDocument,
} from '../../utils/documents'
import { commitContentChange } from '../../utils/git'
import { contentVersion } from '../../utils/version'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, gitPush, deployHookUrl } = useRuntimeConfig().contentDashboard

  const filePath = safeDocumentPath(contentDir, documentPathParam(event))
  const existed = await contentDocumentExists(filePath)

  const { content, version } = await readValidatedBody(event, (value) => {
    if (
      !value ||
      typeof value !== 'object' ||
      typeof (value as Record<string, unknown>).content !== 'string'
    ) {
      throw new TypeError('A content string is required.')
    }
    const body = value as { content: string; version?: unknown }
    return {
      content: body.content,
      version: typeof body.version === 'string' ? body.version : undefined,
    }
  })

  // Optimistic concurrency: never overwrite a file that changed on disk since
  // the editor loaded it.
  if (version !== undefined && existed) {
    const current = contentVersion(await readContentDocument(filePath))
    if (current !== version) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Conflict',
        message:
          'The document changed on disk since it was loaded. Reload it and merge your changes.',
      })
    }
  }

  // Write first: a Git failure must never lose the edit.
  await writeContentDocument(filePath, content)

  const relativePath = toContentPath(contentDir, filePath)
  const gitResult = await commitContentChange({
    contentDir,
    filePath,
    message: `content: ${existed ? 'update' : 'create'} ${relativePath}`,
    gitPush,
    deployHookUrl,
  })

  return { saved: true, version: contentVersion(content), ...gitResult }
})
