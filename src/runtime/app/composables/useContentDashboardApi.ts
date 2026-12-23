/** How far a save got: file, commit, push and deploy. */
export interface ContentDashboardSaveResult {
  saved: boolean
  committed: boolean
  pushed: boolean
  deployed: boolean
  /** Short SHA of the content commit, when one was made. */
  commit: string | null
  /** Content hash after the save, for the next conflict check. */
  version?: string
  warnings: string[]
}

export interface ContentDashboardDocument {
  path: string
  content: string
  /** Content hash from the server, sent back on save to detect conflicts. */
  version?: string
}

export interface ContentHistoryEntry {
  /** Short commit hash. */
  commit: string
  author: string
  /** ISO date of the commit. */
  date: string
  message: string
}

export interface ContentSearchMatch {
  path: string
  /** 1-based line number of the match. */
  line: number
  text: string
}

/** Per-save commit settings. */
export interface ContentCommitOptions {
  message?: string
  push?: boolean
  author?: { name: string; email: string }
}

export interface ContentLinkProblem {
  line: number
  kind: 'link' | 'image'
  target: string
  message: string
}

export interface ContentDocumentMeta {
  path: string
  title?: string
  description?: string
  date?: string
  draft?: boolean
  image?: string
}

export interface ContentMediaTestResult {
  ok: boolean
  read: boolean
  write: boolean
  message: string
}

export interface ContentMediaS3Settings {
  bucket: string
  endpoint: string
  region: string
  publicUrl: string
  prefix: string
  accessKeyId: string
  hasSecretAccessKey: boolean
  configured: boolean
}

export interface ContentMediaSettings {
  defaultDestination: string
  destinations: Array<{
    id: string
    label: string
    driver: 'local' | 's3'
    configured: boolean
  }>
  r2: ContentMediaS3Settings
  s3: ContentMediaS3Settings
}

export interface ContentMediaSettingsUpdate {
  defaultDestination?: string
  r2?: {
    bucket?: string
    endpoint?: string
    region?: string
    publicUrl?: string
    prefix?: string
    accessKeyId?: string
    secretAccessKey?: string
  }
  s3?: {
    bucket?: string
    endpoint?: string
    region?: string
    publicUrl?: string
    prefix?: string
    accessKeyId?: string
    secretAccessKey?: string
  }
}

export interface ContentMediaDestination {
  id: string
  label: string
  driver: 'local' | 's3'
  /** Used when no destination is chosen. */
  default: boolean
}

export interface ContentMediaFile {
  /** Path inside the destination. */
  path: string
  /** Public URL to use in Markdown. */
  url: string
  size: number
  modified: string | null
}

export interface ContentMediaListing {
  destinations: ContentMediaDestination[]
  /** The destination the files belong to. */
  destination: string
  /** Largest upload accepted, in bytes. */
  maxSize: number
  media: ContentMediaFile[]
  /** Sorted relative folder paths inside the destination. */
  directories: string[]
  truncated: boolean
}

const API_BASE = '/api/content-dashboard'

/** Keeps the slashes in a document path while encoding each segment. */
function encodeDocumentPath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

export function useContentDashboardApi() {
  return {
    session: () => $fetch<{ authenticated: boolean }>(`${API_BASE}/session`),
    login: (password: string) =>
      $fetch<{ authenticated: boolean }>(`${API_BASE}/login`, {
        method: 'POST',
        body: { password },
      }),
    logout: () =>
      $fetch<{ authenticated: boolean }>(`${API_BASE}/logout`, {
        method: 'POST',
      }),
    listDocuments: () =>
      $fetch<{ documents: string[]; meta?: ContentDocumentMeta[] }>(`${API_BASE}/documents`),
    getDocument: (path: string) =>
      $fetch<ContentDashboardDocument>(
        `${API_BASE}/documents/${encodeDocumentPath(path)}`,
      ),
    saveDocument: (
      path: string,
      content: string,
      version?: string,
      commit?: ContentCommitOptions,
    ) =>
      $fetch<ContentDashboardSaveResult>(
        `${API_BASE}/documents/${encodeDocumentPath(path)}`,
        { method: 'PUT', body: { content, version, ...commit } },
      ),
    createDocument: (
      path: string,
      content: string,
      commit?: ContentCommitOptions,
    ) =>
      $fetch<ContentDashboardSaveResult>(`${API_BASE}/documents`, {
        method: 'POST',
        body: { path, content, ...commit },
      }),
    renameDocument: (path: string, to: string) =>
      $fetch<ContentDashboardSaveResult>(
        `${API_BASE}/documents/${encodeDocumentPath(path)}/rename`,
        { method: 'POST', body: { to } },
      ),
    deleteDocument: (path: string) =>
      $fetch<ContentDashboardSaveResult>(
        `${API_BASE}/documents/${encodeDocumentPath(path)}`,
        { method: 'DELETE' },
      ),
    /** Git history of one document; `history` is null outside a repository. */
    getHistory: (path: string) =>
      $fetch<{ path: string; history: ContentHistoryEntry[] | null }>(
        `${API_BASE}/documents/${encodeDocumentPath(path)}/history`,
      ),
    /** The document's content at one commit. */
    getRevision: (path: string, commit: string) =>
      $fetch<{ path: string; commit: string; content: string }>(
        `${API_BASE}/documents/${encodeDocumentPath(path)}/revision`,
        { query: { commit } },
      ),
    searchContent: (query: string) =>
      $fetch<{ query: string; matches: ContentSearchMatch[] }>(
        `${API_BASE}/search`,
        { query: { q: query } },
      ),
    /** Internal links and images of unsaved Markdown that do not resolve. */
    checkReferences: (path: string, content: string) =>
      $fetch<{ problems: ContentLinkProblem[] }>(`${API_BASE}/check`, {
        method: 'POST',
        body: { path, content },
      }),
    listMedia: (destination?: string) =>
      $fetch<ContentMediaListing>(`${API_BASE}/media`, {
        query: destination ? { destination } : undefined,
      }),
    createMediaDirectory: (destination: string, directory: string) =>
      $fetch<{ created: boolean; destination: string; directory: string }>(
        `${API_BASE}/media/directories`,
        { method: 'POST', body: { destination, directory } },
      ),
    renameMediaDirectory: (destination: string, from: string, to: string) =>
      $fetch<{ renamed: boolean; destination: string; from: string; to: string }>(
        `${API_BASE}/media/directories`,
        { method: 'PATCH', body: { destination, from, to } },
      ),
    deleteMediaDirectory: (destination: string, directory: string) =>
      $fetch<{ deleted: boolean; destination: string; directory: string }>(
        `${API_BASE}/media/directories`,
        { method: 'DELETE', query: { destination, directory } },
      ),
    moveMedia: (
      destination: string,
      path: string,
      directory: string,
      updateReferences = false,
    ) =>
      $fetch<
        ContentDashboardSaveResult & {
          moved: boolean
          destination: string
          from: string
          path: string
          url?: string
          updatedDocuments?: string[]
        }
      >(`${API_BASE}/media/move`, {
        method: 'POST',
        body: { destination, path, directory, updateReferences },
      }),
    deleteMedia: (destination: string, path: string) =>
      $fetch(`${API_BASE}/media`, {
        method: 'DELETE',
        query: { destination, path },
      }),
    /** Collection and schema fields for a document (needs @nuxt/content). */
    getSchema: (path: string) =>
      $fetch<{ collection: string | null; fields: Record<string, string> }>(
        `${API_BASE}/schema`,
        { query: { path } },
      ),
    uploadMedia: (
      file: File,
      options: { destination: string; directory?: string },
    ) => {
      const body = new FormData()
      body.append('file', file)
      body.append('destination', options.destination)
      if (options.directory) body.append('directory', options.directory)
      return $fetch<
        ContentDashboardSaveResult & {
          destination: string
          path: string
          url: string
          size: number
        }
      >(`${API_BASE}/media`, { method: 'POST', body })
    },
    getMediaSettings: () => $fetch<ContentMediaSettings>(`${API_BASE}/media/settings`),
    saveMediaSettings: (body: ContentMediaSettingsUpdate) =>
      $fetch<ContentMediaSettings>(`${API_BASE}/media/settings`, {
        method: 'PUT',
        body,
      }),
    testMediaDestination: (destination: string) =>
      $fetch<ContentMediaTestResult>(`${API_BASE}/media/test`, {
        method: 'POST',
        body: { destination },
      }),
    mediaReferences: (url: string, path: string) =>
      $fetch<{ references: string[] }>(`${API_BASE}/media/references`, {
        query: { url, path },
      }),
  }
}

/** Human-readable file size. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** The API's error message, or a generic one for network failures. */
export function contentDashboardErrorMessage(error: unknown): string {
  const failure = error as {
    data?: { message?: string; statusMessage?: string }
    statusMessage?: string
    message?: string
  }
  return (
    failure.data?.message ??
    failure.data?.statusMessage ??
    failure.statusMessage ??
    failure.message ??
    'The request failed.'
  )
}
