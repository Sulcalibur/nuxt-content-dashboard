import { ALLOWED_EXTENSIONS, normalizeSafePath } from './github-path-safety'

export interface GitHubRepositoryOptions {
  driver: 'github'
  owner: string
  repository: string
  branch: string
  contentPath: string
  token: string
  apiUrl: string
}

export interface GitHubDocumentRef {
  path: string
  sha: string
}

export interface GitHubDocument extends GitHubDocumentRef {
  content: string
}

export interface GitHubCommitResult {
  commit: string
}

export interface GitHubHistoryEntry {
  commit: string
  author: string
  date: string
  message: string
}

export interface GitHubRepository {
  listDocuments(): Promise<GitHubDocumentRef[]>
  readDocument(path: string): Promise<GitHubDocument | null>
  history(path: string, limit?: number): Promise<GitHubHistoryEntry[]>
  revision(path: string, commit: string): Promise<string | null>
  moveDocument(input: {
    from: string
    to: string
    message: string
    author?: { name: string; email: string }
  }): Promise<GitHubCommitResult>
  writeDocument(input: {
    path: string
    content: string
    message: string
    author?: { name: string; email: string }
  }): Promise<GitHubCommitResult>
  deleteDocument(input: {
    path: string
    message: string
    author?: { name: string; email: string }
  }): Promise<GitHubCommitResult>
}

interface GitHubContentsResponse {
  path?: string
  sha?: string
  encoding?: string
  content?: string
  commit?: { sha?: string }
}

interface GitHubTreeResponse {
  tree?: Array<{ path?: string; type?: string; sha?: string }>
  truncated?: boolean
}

interface GitHubCommitListEntry {
  sha?: string
  commit?: {
    message?: string
    author?: { name?: string; date?: string }
  }
}

interface GitHubRefResponse {
  object?: { sha?: string }
}

interface GitHubCommitResponse {
  tree?: { sha?: string }
}

interface GitHubObjectResponse {
  sha?: string
}

function repositoryPath(options: GitHubRepositoryOptions, path: string): string {
  const normalized = normalizeSafePath(path, ALLOWED_EXTENSIONS, 'document')
  return options.contentPath ? `${options.contentPath}/${normalized}` : normalized
}

function encodedPath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}

function encodedBranch(branch: string): string {
  // A branch name is a single path segment; encode it as one whole segment.
  return encodeURIComponent(branch)
}

function base64Encode(source: string): string {
  const bytes = new TextEncoder().encode(source)
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(binary)
}

function base64Decode(source: string): string {
  const binary = atob(source.replace(/\s/g, ''))
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

function apiUrl(options: GitHubRepositoryOptions, path: string): string {
  return `${options.apiUrl.replace(/\/+$/, '')}${path}`
}

function headers(options: GitHubRepositoryOptions): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${options.token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  }
}

async function request<T>(
  options: GitHubRepositoryOptions,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(apiUrl(options, path), {
    ...init,
    headers: { ...headers(options), ...(init.headers ?? {}) },
  })
  const body = await response.text()
  let parsed: unknown
  try {
    parsed = body ? JSON.parse(body) : null
  } catch {
    parsed = body
  }
  if (!response.ok) {
    const message =
      parsed && typeof parsed === 'object' && 'message' in parsed
        ? String((parsed as { message: unknown }).message)
        : body || response.statusText
    throw new Error(`GitHub API request failed (${response.status}): ${message}`)
  }
  return parsed as T
}

async function readContents(
  options: GitHubRepositoryOptions,
  path: string,
  ref = options.branch,
): Promise<GitHubDocument | null> {
  const remotePath = repositoryPath(options, path)
  let response: GitHubContentsResponse
  try {
    response = await request<GitHubContentsResponse>(
      options,
      `/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repository)}/contents/${encodedPath(remotePath)}?ref=${encodeURIComponent(ref)}`,
    )
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('GitHub API request failed (404):')) {
      return null
    }
    throw error
  }
  if (response.encoding !== 'base64' || typeof response.content !== 'string' || !response.sha) {
    throw new Error(`GitHub did not return a readable file for "${path}".`)
  }
  return {
    path: normalizeSafePath(path, ALLOWED_EXTENSIONS, 'document'),
    sha: response.sha,
    content: base64Decode(response.content),
  }
}

function commitFrom(response: GitHubContentsResponse, operation: string): GitHubCommitResult {
  const commit = response.commit?.sha
  if (!commit) throw new Error(`GitHub did not return a commit SHA after ${operation}.`)
  return { commit }
}

export function createGitHubRepository(
  options: GitHubRepositoryOptions,
): GitHubRepository {
  return {
    async listDocuments(): Promise<GitHubDocumentRef[]> {
      const root = options.contentPath ? `${options.contentPath}/` : ''
      const response = await request<GitHubTreeResponse>(
        options,
        `/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repository)}/git/trees/${encodedBranch(options.branch)}?recursive=1`,
      )
      if (response.truncated) {
        throw new Error('GitHub returned a truncated repository tree. Reduce the repository size or contentPath.')
      }
      return (response.tree ?? [])
        .filter(
          (entry): entry is { path: string; type: 'blob'; sha: string } =>
            entry.type === 'blob' &&
            typeof entry.path === 'string' &&
            typeof entry.sha === 'string' &&
            entry.path.startsWith(root) &&
            ALLOWED_EXTENSIONS.has(entry.path.slice(entry.path.lastIndexOf('.')).toLowerCase()),
        )
        .map((entry) => ({
          path: entry.path.slice(root.length),
          sha: entry.sha,
        }))
        .sort((a, b) => a.path.localeCompare(b.path))
    },

    readDocument(path: string): Promise<GitHubDocument | null> {
      return readContents(options, path)
    },

    async history(path: string, limit = 30): Promise<GitHubHistoryEntry[]> {
      const count = Math.min(Math.max(limit, 1), 100)
      const remotePath = repositoryPath(options, path)
      const entries = await request<GitHubCommitListEntry[]>(
        options,
        `/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repository)}/commits?path=${encodeURIComponent(remotePath)}&sha=${encodedBranch(options.branch)}&per_page=${count}`,
      )
      return entries.flatMap((entry) =>
        entry.sha && entry.commit
          ? [{
              commit: entry.sha,
              author: entry.commit.author?.name ?? '',
              date: entry.commit.author?.date ?? '',
              message: entry.commit.message ?? '',
            }]
          : [],
      )
    },

    async revision(path: string, commit: string): Promise<string | null> {
      if (!/^[0-9a-f]{4,40}$/i.test(commit)) return null
      const document = await readContents(options, path, commit)
      return document?.content ?? null
    },

    async moveDocument(input): Promise<GitHubCommitResult> {
      const from = normalizeSafePath(input.from, ALLOWED_EXTENSIONS, 'document')
      const to = normalizeSafePath(input.to, ALLOWED_EXTENSIONS, 'document')
      const current = await readContents(options, from)
      if (!current) throw new Error(`No document exists at "${from}".`)
      if (await readContents(options, to)) {
        throw new Error(`A document already exists at "${to}".`)
      }
      const ref = await request<GitHubRefResponse>(
        options,
        `/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repository)}/git/ref/heads/${encodedBranch(options.branch)}`,
      )
      const head = ref.object?.sha
      if (!head) throw new Error('GitHub did not return the branch head SHA.')
      const headCommit = await request<GitHubCommitResponse>(
        options,
        `/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repository)}/git/commits/${head}`,
      )
      const baseTree = headCommit.tree?.sha
      if (!baseTree) throw new Error('GitHub did not return the branch tree SHA.')
      const blob = await request<GitHubObjectResponse>(
        options,
        `/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repository)}/git/blobs`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: base64Encode(current.content), encoding: 'base64' }),
        },
      )
      if (!blob.sha) throw new Error('GitHub did not return a blob SHA.')
      const tree = await request<GitHubObjectResponse>(
        options,
        `/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repository)}/git/trees`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            base_tree: baseTree,
            tree: [
              { path: repositoryPath(options, to), mode: '100644', type: 'blob', sha: blob.sha },
              { path: repositoryPath(options, from), mode: '100644', type: 'blob', sha: null },
            ],
          }),
        },
      )
      if (!tree.sha) throw new Error('GitHub did not return a tree SHA.')
      const commit = await request<GitHubObjectResponse>(
        options,
        `/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repository)}/git/commits`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: input.message,
            tree: tree.sha,
            parents: [head],
            ...(input.author ? { author: input.author, committer: input.author } : {}),
          }),
        },
      )
      if (!commit.sha) throw new Error('GitHub did not return the rename commit SHA.')
      await request<GitHubObjectResponse>(
        options,
        `/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repository)}/git/refs/heads/${encodedBranch(options.branch)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sha: commit.sha, force: false }),
        },
      )
      return { commit: commit.sha }
    },

    async writeDocument(input: {
      path: string
      content: string
      message: string
      author?: { name: string; email: string }
    }): Promise<GitHubCommitResult> {
      const path = normalizeSafePath(input.path, ALLOWED_EXTENSIONS, 'document')
      const current = await readContents(options, path)
      const body: Record<string, unknown> = {
        message: input.message,
        content: base64Encode(input.content),
        branch: options.branch,
      }
      if (current) body.sha = current.sha
      if (input.author) {
        body.author = input.author
        body.committer = input.author
      }
      const response = await request<GitHubContentsResponse>(
        options,
        `/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repository)}/contents/${encodedPath(repositoryPath(options, path))}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      )
      return commitFrom(response, `writing "${path}"`)
    },

    async deleteDocument(input: {
      path: string
      message: string
      author?: { name: string; email: string }
    }): Promise<GitHubCommitResult> {
      const path = normalizeSafePath(input.path, ALLOWED_EXTENSIONS, 'document')
      const current = await readContents(options, path)
      if (!current) throw new Error(`No document exists at "${path}".`)
      const body: Record<string, unknown> = {
        message: input.message,
        sha: current.sha,
        branch: options.branch,
      }
      if (input.author) {
        body.author = input.author
        body.committer = input.author
      }
      const response = await request<GitHubContentsResponse>(
        options,
        `/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repository)}/contents/${encodedPath(repositoryPath(options, path))}`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      )
      return commitFrom(response, `deleting "${path}"`)
    },
  }
}
