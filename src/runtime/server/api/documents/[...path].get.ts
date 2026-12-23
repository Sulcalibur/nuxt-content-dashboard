import { createError, defineEventHandler, getQuery } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import {
  contentDocumentExists,
  documentPathParam,
  readContentDocument,
  safeDocumentPath,
  toContentPath,
} from '../../utils/documents'
import {
  githubRepository,
  safeGitHubDocumentPath,
} from '../../utils/content-repository'
import { contentFileHistory, contentFileRevision } from '../../utils/git'
import { contentVersion } from '../../utils/version'

const HISTORY_SUFFIX = '/history'
const REVISION_SUFFIX = '/revision'

/**
 * Registered as the GET handler of `/documents/**:path`. A separate
 * `/documents/**:path/history` route would never be reached, because the
 * router matches the first wildcard route for every deeper path, so the
 * suffixes are validated here (the POST handler does the same for `/rename`).
 */
export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir, repository } = useRuntimeConfig().contentDashboard
  const remote = githubRepository(repository)
  const rawPath = documentPathParam(event)

  if (remote) {
    if (rawPath.endsWith(HISTORY_SUFFIX)) {
      const path = safeGitHubDocumentPath(rawPath.slice(0, -HISTORY_SUFFIX.length))
      if (!(await remote.readDocument(path))) {
        throw createError({
          statusCode: 404,
          statusMessage: 'Not Found',
          message: 'No document exists at that path.',
        })
      }
      return { path, history: await remote.history(path) }
    }

    if (rawPath.endsWith(REVISION_SUFFIX)) {
      const path = safeGitHubDocumentPath(rawPath.slice(0, -REVISION_SUFFIX.length))
      const commit = String(getQuery(event).commit ?? '')
      if (!(await remote.readDocument(path))) {
        throw createError({
          statusCode: 404,
          statusMessage: 'Not Found',
          message: 'No document exists at that path.',
        })
      }
      const content = await remote.revision(path, commit)
      if (content === null) {
        throw createError({
          statusCode: 404,
          statusMessage: 'Not Found',
          message: 'That revision could not be read.',
        })
      }
      return { path, commit, content }
    }

    const path = safeGitHubDocumentPath(rawPath)
    const document = await remote.readDocument(path)
    if (!document) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Not Found',
        message: 'No document exists at that path.',
      })
    }
    return { path, content: document.content, version: contentVersion(document.content) }
  }

  if (rawPath.endsWith(HISTORY_SUFFIX)) {
    const filePath = safeDocumentPath(
      contentDir,
      rawPath.slice(0, -HISTORY_SUFFIX.length),
    )
    if (!(await contentDocumentExists(filePath))) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Not Found',
        message: 'No document exists at that path.',
      })
    }
    const history = await contentFileHistory({ contentDir, filePath })
    return { path: toContentPath(contentDir, filePath), history }
  }

  if (rawPath.endsWith(REVISION_SUFFIX)) {
    const commit = String(getQuery(event).commit ?? '')
    const filePath = safeDocumentPath(
      contentDir,
      rawPath.slice(0, -REVISION_SUFFIX.length),
    )
    if (!(await contentDocumentExists(filePath))) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Not Found',
        message: 'No document exists at that path.',
      })
    }
    const content = await contentFileRevision({ contentDir, filePath, commit })
    if (content === null) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Not Found',
        message: 'That revision could not be read.',
      })
    }
    return { path: toContentPath(contentDir, filePath), commit, content }
  }

  const filePath = safeDocumentPath(contentDir, rawPath)
  if (!(await contentDocumentExists(filePath))) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Not Found',
      message: 'No document exists at that path.',
    })
  }

  const content = await readContentDocument(filePath)
  return {
    path: toContentPath(contentDir, filePath),
    content,
    version: contentVersion(content),
  }
})
