import { createError, defineEventHandler, readValidatedBody } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import { readCommitOptions } from '../../utils/commit-options'
import {
  contentDocumentExists,
  documentPathParam,
  readContentDocument,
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
import { contentVersion } from '../../utils/version'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, repository, gitPush, deployHookUrl } =
    useRuntimeConfig().contentDashboard
  const remote = githubRepository(repository)

  const body = await readValidatedBody(event, (value) => {
    if (
      !value ||
      typeof value !== 'object' ||
      typeof (value as Record<string, unknown>).content !== 'string'
    ) {
      throw new TypeError('A content string is required.')
    }
    const body = value as { content: string; version?: unknown }
    return {
      content: body.content,
      version: typeof body.version === 'string' ? body.version : undefined,
      commit: readCommitOptions(value),
    }
  })

  if (remote) {
    const path = safeGitHubDocumentPath(documentPathParam(event))
    const current = await remote.readDocument(path)
    if (body.version !== undefined && current && contentVersion(current.content) !== body.version) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Conflict',
        message:
          'The document changed in GitHub since it was loaded. Reload it and merge your changes.',
      })
    }
    const result = await remote.writeDocument({
      path,
      content: body.content,
      message:
        body.commit.message ?? `content: ${current ? 'update' : 'create'} ${path}`,
      author: body.commit.author,
    })
    const outcome = await completeGitHubCommit(result.commit, deployHookUrl)
    if (body.commit.push === false) {
      outcome.warnings.push('GitHub repository commits are always pushed; commit.push was ignored.')
    }
    return { saved: true, version: contentVersion(body.content), ...outcome }
  }

  const filePath = safeDocumentPath(contentDir, documentPathParam(event))
  const existed = await contentDocumentExists(filePath)

  // Optimistic concurrency: never overwrite a file that changed on disk since
  // the editor loaded it.
  if (body.version !== undefined && existed) {
    const current = contentVersion(await readContentDocument(filePath))
    if (current !== body.version) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Conflict',
        message:
          'The document changed on disk since it was loaded. Reload it and merge your changes.',
      })
    }
  }

  // Write first: a Git failure must never lose the edit.
  await writeContentDocument(filePath, body.content)

  const relativePath = toContentPath(contentDir, filePath)
  const gitResult = await commitContentChange({
    contentDir,
    filePath,
    message:
      body.commit.message ??
      `content: ${existed ? 'update' : 'create'} ${relativePath}`,
    gitPush: body.commit.push ?? gitPush,
    deployHookUrl,
    author: body.commit.author,
  })

  return { saved: true, version: contentVersion(body.content), ...gitResult }
})
