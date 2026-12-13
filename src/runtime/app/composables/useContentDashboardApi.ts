export interface ContentDashboardDocument {
  path: string
  content: string
}

/** How far a save got: file, commit, push and deploy. */
export interface ContentDashboardSaveResult {
  saved: boolean
  committed: boolean
  pushed: boolean
  deployed: boolean
  /** Short SHA of the content commit, when one was made. */
  commit: string | null
  warnings: string[]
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
    session: () =>
      $fetch<{ authenticated: boolean }>(`${API_BASE}/session`),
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
      $fetch<{ documents: string[] }>(`${API_BASE}/documents`),
    getDocument: (path: string) =>
      $fetch<ContentDashboardDocument>(
        `${API_BASE}/documents/${encodeDocumentPath(path)}`,
      ),
    saveDocument: (path: string, content: string) =>
      $fetch<ContentDashboardSaveResult>(
        `${API_BASE}/documents/${encodeDocumentPath(path)}`,
        { method: 'PUT', body: { content } },
      ),
    createDocument: (path: string, content: string) =>
      $fetch<ContentDashboardSaveResult>(`${API_BASE}/documents`, {
        method: 'POST',
        body: { path, content },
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
  }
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
