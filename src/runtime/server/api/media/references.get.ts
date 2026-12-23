import { defineEventHandler, getQuery } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import { findMediaReferences } from '../../utils/documents'
import { githubRepository } from '../../utils/content-repository'
import { findGitHubMediaReferences } from '../../utils/github-documents'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, repository } = useRuntimeConfig().contentDashboard
  const query = getQuery(event)
  const url = typeof query.url === 'string' ? query.url : ''
  const path = typeof query.path === 'string' ? query.path : ''
  const remote = githubRepository(repository)
  const references = remote
    ? await findGitHubMediaReferences(remote, [url, path].filter(Boolean))
    : await findMediaReferences(contentDir, [url, path].filter(Boolean))
  return { references }
})
