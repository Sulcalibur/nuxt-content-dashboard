import { createError, defineEventHandler, getQuery } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../utils/auth'
import { searchContentDocuments } from '../utils/documents'
import { githubRepository } from '../utils/content-repository'
import { searchGitHubDocuments } from '../utils/github-documents'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, repository } = useRuntimeConfig().contentDashboard
  const query = String(getQuery(event).q ?? '').trim()
  if (query.length > 200) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'The search query is too long.',
    })
  }
  if (!query) return { query, matches: [] }

  const remote = githubRepository(repository)
  return {
    query,
    matches: remote
      ? await searchGitHubDocuments(remote, query)
      : await searchContentDocuments(contentDir, query),
  }
})
