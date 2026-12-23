import { createError, defineEventHandler, readValidatedBody } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import { readCommitOptions } from '../../utils/commit-options'
import {
  contentDocumentExists,
  safeDocumentPath,
  toContentPath,
  writeContentDocument,
} from '../../utils/documents'
import {
  completeGitHubCommit,
  githubRepository,
  safeGitHubDocumentPath,
} from '../../utils/content-repository'
import { commitContentChange } from '../../utils/git'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, repository, gitPush, deployHookUrl } =
    useRuntimeConfig().contentDashboard

  const { path, content, commit } = await readValidatedBody(event, (value) => {
    if (!value || typeof value !== 'object') {
      throw new TypeError('A document path and content are required.')
    }
    const { path, content } = value as Record<string, unknown>
    if (typeof path !== 'string' || !path) {
      throw new TypeError('A document path is required.')
    }
    if (typeof content !== 'string') {
      throw new TypeError('A content string is required.')
    }
    return { path, content, commit: readCommitOptions(value) }
  })

  const remote = githubRepository(repository)
  if (remote) {
    const safePath = safeGitHubDocumentPath(path)
    if (await remote.readDocument(safePath)) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Conflict',
        message: 'A document already exists at that path.',
      })
    }
    const result = await remote.writeDocument({
      path: safePath,
      content,
      message: commit.message ?? `content: create ${safePath}`,
      author: commit.author,
    })
    const outcome = await completeGitHubCommit(result.commit, deployHookUrl)
    if (commit.push === false) {
      outcome.warnings.push('GitHub repository commits are always pushed; commit.push was ignored.')
    }
    return { saved: true, ...outcome }
  }

  const filePath = safeDocumentPath(contentDir, path)
  if (await contentDocumentExists(filePath)) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Conflict',
      message: 'A document already exists at that path.',
    })
  }

  await writeContentDocument(filePath, content)

  const gitResult = await commitContentChange({
    contentDir,
    filePath,
    message: commit.message ?? `content: create ${toContentPath(contentDir, filePath)}`,
    gitPush: commit.push ?? gitPush,
    deployHookUrl,
    author: commit.author,
  })

  return { saved: true, ...gitResult }
})
