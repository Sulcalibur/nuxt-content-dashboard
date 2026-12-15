import { defineEventHandler, readValidatedBody } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../utils/auth'
import { checkContentReferences } from '../utils/links'
import { dashboardMedia } from '../utils/media-options'

/** Checks the links and images of unsaved Markdown against the content directory and the local media destinations. */
export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir } = useRuntimeConfig().contentDashboard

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

  // Only Markdown has links to check.
  if (!/\.(?:md|mdx)$/i.test(path)) return { problems: [] }

  const problems = await checkContentReferences({
    content,
    path,
    contentDir,
    destinations: dashboardMedia().destinations,
  })
  return { problems }
})
