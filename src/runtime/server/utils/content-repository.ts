import { createError } from 'h3'
import {
  createGitHubRepository,
  type GitHubRepositoryOptions,
} from './github-repository'
import { ALLOWED_EXTENSIONS, normalizeSafePath } from './github-path-safety'

type GitHubRuntimeRepository = {
  driver: 'github'
  owner: string
  repository: string
  branch: string
  contentPath: string
  token?: string
  apiUrl?: string
}

export function isGitHubRepository(
  repository: unknown,
): repository is GitHubRuntimeRepository {
  if (!repository || typeof repository !== 'object') return false
  const value = repository as Record<string, unknown>
  return (
    value.driver === 'github' &&
    typeof value.owner === 'string' &&
    typeof value.repository === 'string' &&
    typeof value.branch === 'string' &&
    typeof value.contentPath === 'string'
  )
}

export function safeGitHubDocumentPath(input: unknown): string {
  try {
    return normalizeSafePath(input, ALLOWED_EXTENSIONS, 'document')
  } catch (error) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: (error as Error).message,
    })
  }
}

export async function completeGitHubCommit(
  commit: string,
  deployHookUrl?: string,
): Promise<{
  committed: true
  pushed: true
  deployed: boolean
  commit: string
  warnings: string[]
}> {
  const warnings: string[] = []
  let deployed = false
  if (deployHookUrl) {
    try {
      const response = await fetch(deployHookUrl, { method: 'POST' })
      if (!response.ok) {
        warnings.push(`Deploy hook returned HTTP ${response.status}.`)
      } else {
        deployed = true
      }
    } catch (error) {
      warnings.push(`Deploy hook failed: ${(error as Error).message}`)
    }
  }
  return { committed: true, pushed: true, deployed, commit, warnings }
}

export function githubRepository(repository: unknown) {
  if (!isGitHubRepository(repository)) return null
  if (!repository.token) {
    throw new Error(
      'The GitHub content repository needs NUXT_CONTENT_DASHBOARD_REPOSITORY_TOKEN.',
    )
  }
  const options: GitHubRepositoryOptions = {
    driver: 'github',
    owner: repository.owner,
    repository: repository.repository,
    branch: repository.branch,
    contentPath: repository.contentPath,
    token: repository.token,
    apiUrl: repository.apiUrl || 'https://api.github.com',
  }
  return createGitHubRepository(options)
}
