import { defineEventHandler, readValidatedBody } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import {
  contentDocumentExists,
  documentPathParam,
  safeDocumentPath,
  toContentPath,
  writeContentDocument,
} from '../../utils/documents'
import { commitContentChange } from '../../utils/git'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, gitPush, deployHookUrl } = useRuntimeConfig().contentDashboard

  const filePath = safeDocumentPath(contentDir, documentPathParam(event))
  const existed = await contentDocumentExists(filePath)

  const { content } = await readValidatedBody(event, (value) => {
    if (
      !value ||
      typeof value !== 'object' ||
      typeof (value as Record<string, unknown>).content !== 'string'
    ) {
      throw new TypeError('A content string is required.')
    }
    return { content: (value as { content: string }).content }
  })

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

  return { saved: true, ...gitResult }
})
