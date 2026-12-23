import { createError, defineEventHandler } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import {
  contentDocumentExists,
  documentPathParam,
  safeDocumentPath,
  toContentPath,
} from '../../utils/documents'
import {
  completeGitHubCommit,
  githubRepository,
  safeGitHubDocumentPath,
} from '../../utils/content-repository'
import { removeContentFile } from '../../utils/git'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, repository, gitPush, deployHookUrl } =
    useRuntimeConfig().contentDashboard
  const rawPath = documentPathParam(event)
  const remote = githubRepository(repository)

  if (remote) {
    const path = safeGitHubDocumentPath(rawPath)
    if (!(await remote.readDocument(path))) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Not Found',
        message: 'No document exists at that path.',
      })
    }
    const result = await remote.deleteDocument({
      path,
      message: `content: delete ${path}`,
    })
    return {
      saved: true,
      ...(await completeGitHubCommit(result.commit, deployHookUrl)),
    }
  }

  const filePath = safeDocumentPath(contentDir, rawPath)
  if (!(await contentDocumentExists(filePath))) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Not Found',
      message: 'No document exists at that path.',
    })
  }

  const result = await removeContentFile({
    contentDir,
    filePath,
    message: `content: delete ${toContentPath(contentDir, filePath)}`,
    gitPush,
    deployHookUrl,
  })

  return {
    saved: result.removed,
    committed: result.committed,
    pushed: result.pushed,
    deployed: result.deployed,
    commit: result.commit,
    warnings: result.warnings,
  }
})
