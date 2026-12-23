export type ContentRepositoryDriver = 'filesystem' | 'github'

export interface ContentRepositoryOptions {
  /** Where editable documents are stored. Defaults to the local checkout. */
  driver?: ContentRepositoryDriver
  /** GitHub account or organisation that owns the repository. */
  owner?: string
  /** GitHub repository name, without `.git`. */
  repository?: string
  /** Branch to commit content changes to. @default 'main' */
  branch?: string
  /** Repository directory containing Nuxt Content files. @default contentDir */
  contentPath?: string
  /** GitHub token. Prefer NUXT_CONTENT_DASHBOARD_REPOSITORY_TOKEN. */
  token?: string
  /** GitHub API base URL. @default https://api.github.com */
  apiUrl?: string
}

export interface ResolvedContentRepositoryOptions {
  driver: ContentRepositoryDriver
  owner?: string
  repository?: string
  branch?: string
  contentPath?: string
  token?: string
  apiUrl?: string
}

export function resolveContentRepositoryOptions(
  repository: ContentRepositoryOptions | undefined,
  contentDir: string,
): ResolvedContentRepositoryOptions {
  const value = repository ?? {}
  if ((value.driver ?? 'filesystem') === 'filesystem') {
    return { driver: 'filesystem' }
  }
  if (!value.owner?.trim()) {
    throw new Error('contentDashboard.repository.owner is required for the GitHub driver.')
  }
  if (!value.repository?.trim()) {
    throw new Error('contentDashboard.repository.repository is required for the GitHub driver.')
  }
  return {
    driver: 'github',
    owner: value.owner.trim(),
    repository: value.repository.trim(),
    branch: value.branch?.trim() || 'main',
    contentPath: value.contentPath?.trim() || contentDir.replaceAll('\\', '/').replace(/^\/+|\/+$/g, ''),
    ...(value.token?.trim() ? { token: value.token.trim() } : {}),
    ...(value.apiUrl?.trim() ? { apiUrl: value.apiUrl.trim().replace(/\/+$/, '') } : {}),
  }
}
