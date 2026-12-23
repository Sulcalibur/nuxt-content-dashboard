export const ALLOWED_EXTENSIONS = new Set([
  '.md',
  '.mdx',
  '.json',
  '.yml',
  '.yaml',
])

export class UnsafeGitHubPathError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnsafeGitHubPathError'
  }
}

/** Normalises a repository-relative document path without touching the filesystem. */
export function normalizeSafePath(
  input: unknown,
  extensions: Set<string>,
  kind: string,
): string {
  if (typeof input !== 'string' || input.length === 0) {
    throw new UnsafeGitHubPathError(`A ${kind} path is required.`)
  }
  if (input.length > 1024) {
    throw new UnsafeGitHubPathError(`The ${kind} path is too long.`)
  }
  if (input.includes('\0')) {
    throw new UnsafeGitHubPathError(`The ${kind} path must not contain null bytes.`)
  }
  if (input.startsWith('/') || /^[a-z]:[\\/]/i.test(input)) {
    throw new UnsafeGitHubPathError(`The ${kind} path must be relative.`)
  }
  const segments = input.replaceAll('\\', '/').split('/')
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new UnsafeGitHubPathError(`The ${kind} path contains an invalid segment.`)
  }
  const path = segments.join('/')
  const dot = path.lastIndexOf('.')
  if (dot < 0 || !extensions.has(path.slice(dot).toLowerCase())) {
    throw new UnsafeGitHubPathError(`The ${kind} path has an unsupported extension.`)
  }
  return path
}
