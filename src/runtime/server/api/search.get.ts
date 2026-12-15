import { createError, defineEventHandler, getQuery } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../utils/auth'
import { searchContentDocuments } from '../utils/documents'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir } = useRuntimeConfig().contentDashboard

  const query = String(getQuery(event).q ?? '').trim()
  if (query.length > 200) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'The search query is too long.',
    })
  }
  if (!query) return { query, matches: [] }

  return { query, matches: await searchContentDocuments(contentDir, query) }
})
