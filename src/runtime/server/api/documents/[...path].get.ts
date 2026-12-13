import { createError, defineEventHandler } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import {
  contentDocumentExists,
  documentPathParam,
  readContentDocument,
  safeDocumentPath,
  toContentPath,
} from '../../utils/documents'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir } = useRuntimeConfig().contentDashboard

  const filePath = safeDocumentPath(contentDir, documentPathParam(event))
  if (!(await contentDocumentExists(filePath))) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Not Found',
      message: 'No document exists at that path.',
    })
  }

  return {
    path: toContentPath(contentDir, filePath),
    content: await readContentDocument(filePath),
  }
})
