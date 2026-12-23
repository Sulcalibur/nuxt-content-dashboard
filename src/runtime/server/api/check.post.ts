import { defineEventHandler, readValidatedBody } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../utils/auth'
import { checkContentReferences } from '../utils/links'
import { dashboardMedia } from '../utils/media-options'
import { githubRepository } from '../utils/content-repository'
import { checkGitHubContentReferences } from '../utils/github-documents'

/** Checks the links and images of unsaved Markdown against content and media. */
export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, repository } = useRuntimeConfig().contentDashboard

  const { path, content } = await readValidatedBody(event, (value) => {
    if (
      !value ||
      typeof value !== 'object' ||
      typeof (value as Record<string, unknown>).path !== 'string' ||
      typeof (value as Record<string, unknown>).content !== 'string'
    ) {
      throw new TypeError('A document path and content are required.')
    }
    return value as { path: string; content: string }
  })

  if (!/\.(?:md|mdx)$/i.test(path)) return { problems: [] }

  const media = dashboardMedia()
  const remote = githubRepository(repository)
  const problems = remote
    ? await checkGitHubContentReferences({
        repository: remote,
        content,
        path,
        destinations: media.destinations,
      })
    : await checkContentReferences({
        content,
        path,
        contentDir,
        destinations: media.destinations,
      })
  return { problems }
})
