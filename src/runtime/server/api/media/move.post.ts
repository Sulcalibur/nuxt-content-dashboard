import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createError, defineEventHandler, readBody } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import { replaceMediaReferences } from '../../utils/documents'
import {
  completeGitHubCommit,
  githubRepository,
} from '../../utils/content-repository'
import { replaceGitHubMediaReferences } from '../../utils/github-documents'
import { commitContentChange, moveContentFile, noGitChange } from '../../utils/git'
import {
  mediaExists,
  mediaUrlFor,
  moveMedia,
  resolveMediaDestination,
  safeMediaDirectory,
  safeMediaPath,
} from '../../utils/media'
import { dashboardMedia } from '../../utils/media-options'
import { mediaPublicUrl, uniqueMediaPath } from '../../utils/media-path'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const mediaOptions = dashboardMedia()
  const { contentDir, repository, gitPush, deployHookUrl } =
    useRuntimeConfig().contentDashboard
  const body =
    (await readBody<{
      destination?: unknown
      path?: unknown
      directory?: unknown
      updateReferences?: unknown
    }>(event)) ?? {}

  const destination = resolveMediaDestination(mediaOptions, body.destination)
  const fromPath = safeMediaPath(destination, body.path)
  const targetDir =
    typeof body.directory === 'string' && body.directory.trim()
      ? safeMediaDirectory(destination, body.directory)
      : ''

  const filename = fromPath.slice(fromPath.lastIndexOf('/') + 1)
  const desiredPath = targetDir ? `${targetDir}/${filename}` : filename

  if (desiredPath === fromPath) {
    return {
      moved: false,
      destination: destination.id,
      from: fromPath,
      path: fromPath,
      updatedDocuments: [] as string[],
      ...noGitChange(),
    }
  }

  if (!(await mediaExists(destination, fromPath))) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Not Found',
      message: 'No media file exists at that path.',
    })
  }

  const targetPath = await uniqueMediaPath(desiredPath, (candidate) =>
    mediaExists(destination, candidate),
  )
  const fromUrl = mediaUrlFor(destination, fromPath)
  const toUrl = mediaUrlFor(destination, targetPath)
  const remote = githubRepository(repository)

  if (remote && destination.driver === 's3') {
    const moved = await moveMedia(destination, fromPath, targetPath)
    const references = await replaceGitHubMediaReferences(
      remote,
      fromUrl,
      toUrl,
      (path) => `content: update media link in ${path}`,
    )
    const outcome = references.commit
      ? await completeGitHubCommit(references.commit, deployHookUrl)
      : noGitChange()
    return {
      destination: destination.id,
      from: fromPath,
      path: moved.path,
      url: moved.url,
      updatedDocuments: references.updated,
      ...outcome,
    }
  }

  async function applyReferenceUpdates(): Promise<string[]> {
    if (body.updateReferences === false) return []
    const updated = await replaceMediaReferences(contentDir, fromUrl, toUrl)
    for (const docPath of updated) {
      await commitContentChange({
        contentDir,
        filePath: join(contentDir, docPath),
        message: `content: update media link in ${docPath}`,
        gitPush,
        deployHookUrl,
      })
    }
    return updated
  }

  if (destination.driver === 'local' && destination.git) {
    const fromAbs = join(destination.dir, fromPath)
    const toAbs = join(destination.dir, targetPath)
    await mkdir(dirname(toAbs), { recursive: true })
    const gitResult = await moveContentFile({
      contentDir: destination.dir,
      from: fromAbs,
      to: toAbs,
      message: `content: move media ${fromPath} -> ${targetPath}`,
      gitPush,
      deployHookUrl,
    })
    const updatedDocuments = gitResult.moved ? await applyReferenceUpdates() : []
    return {
      destination: destination.id,
      from: fromPath,
      path: targetPath,
      url: mediaPublicUrl(destination.publicPath, targetPath),
      updatedDocuments,
      ...gitResult,
    }
  }

  const moved = await moveMedia(destination, fromPath, targetPath)
  const updatedDocuments = remote
    ? []
    : await applyReferenceUpdates()
  return {
    moved: true,
    destination: destination.id,
    from: fromPath,
    path: moved.path,
    url: moved.url,
    updatedDocuments,
    ...noGitChange(),
  }
})
