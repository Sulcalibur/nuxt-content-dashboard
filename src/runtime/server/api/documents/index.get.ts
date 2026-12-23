import { defineEventHandler } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import { listContentDocumentMetas } from '../../utils/documents'
import { githubRepository } from '../../utils/content-repository'
import { listGitHubDocumentMetas } from '../../utils/github-documents'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, repository } = useRuntimeConfig().contentDashboard
  const remote = githubRepository(repository)
  const meta = remote
    ? await listGitHubDocumentMetas(remote)
    : await listContentDocumentMetas(contentDir)
  return {
    documents: meta.map((entry) => entry.path),
    meta,
  }
})
