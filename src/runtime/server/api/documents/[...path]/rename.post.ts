import { createError, defineEventHandler, readValidatedBody } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../../utils/auth'
import {
  contentDocumentExists,
  documentPathParam,
  safeDocumentPath,
  toContentPath,
} from '../../../utils/documents'
import {
  completeGitHubCommit,
  githubRepository,
  safeGitHubDocumentPath,
} from '../../../utils/content-repository'
import { moveContentFile } from '../../../utils/git'

const RENAME_SUFFIX = '/rename'

/**
 * Registered as the POST handler of `/documents/**:path`: a separate
 * `/documents/**:path/rename` route would never be reached, because the
 * router matches the first wildcard route for every deeper path.
 */
export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, repository, gitPush, deployHookUrl } =
    useRuntimeConfig().contentDashboard

  const rawPath = documentPathParam(event)
  if (!rawPath.endsWith(RENAME_SUFFIX)) {
    throw createError({
      statusCode: 405,
      statusMessage: 'Method Not Allowed',
      message: 'Use POST /documents/<path>/rename to rename a document.',
    })
  }

  const { to } = await readValidatedBody(event, (value) => {
    if (
      !value ||
      typeof value !== 'object' ||
      typeof (value as Record<string, unknown>).to !== 'string'
    ) {
      throw new Error('A destination path is required.')
    }
    return { to: (value as { to: string }).to }
  })

  const remote = githubRepository(repository)
  if (remote) {
    const from = safeGitHubDocumentPath(rawPath.slice(0, -RENAME_SUFFIX.length))
    const destination = safeGitHubDocumentPath(to)
    if (from === destination) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Bad Request',
        message: 'The new path is the same as the current path.',
      })
    }
    if (!(await remote.readDocument(from))) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Not Found',
        message: 'No document exists at that path.',
      })
    }
    if (await remote.readDocument(destination)) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Conflict',
        message: 'A document already exists at the destination path.',
      })
    }
    const result = await remote.moveDocument({
      from,
      to: destination,
      message: `content: rename ${from} to ${destination}`,
    })
    return {
      saved: true,
      ...(await completeGitHubCommit(result.commit, deployHookUrl)),
    }
  }

  const fromPath = safeDocumentPath(
    contentDir,
    rawPath.slice(0, -RENAME_SUFFIX.length),
  )
  const toPath = safeDocumentPath(contentDir, to)

  if (fromPath === toPath) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'The new path is the same as the current path.',
    })
  }
  if (!(await contentDocumentExists(fromPath))) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Not Found',
      message: 'No document exists at that path.',
    })
  }
  if (await contentDocumentExists(toPath)) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Conflict',
      message: 'A document already exists at the destination path.',
    })
  }

  const result = await moveContentFile({
    contentDir,
    from: fromPath,
    to: toPath,
    message: `content: rename ${toContentPath(contentDir, fromPath)} to ${toContentPath(contentDir, toPath)}`,
    gitPush,
    deployHookUrl,
  })

  return {
    saved: result.moved,
    committed: result.committed,
    pushed: result.pushed,
    deployed: result.deployed,
    commit: result.commit,
    warnings: result.warnings,
  }
})
