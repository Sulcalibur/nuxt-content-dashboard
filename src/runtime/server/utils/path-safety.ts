import { existsSync, realpathSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from 'node:path'

/** File types the dashboard may read and write as documents. */
export const ALLOWED_EXTENSIONS = new Set([
  '.md',
  '.mdx',
  '.json',
  '.yml',
  '.yaml',
])

/** File types the media library may list and upload. */
export const MEDIA_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.svg',
  '.pdf',
  '.mp4',
  '.webm',
  '.mp3',
  '.wav',
])

/** Thrown for any path that is not a plain file path inside its directory. */
export class UnsafePathError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnsafePathError'
  }
}

/**
 * Real path of `path`, resolving symlinks for the deepest ancestor that
 * exists. Used so a symlink inside the content directory cannot point writes
 * somewhere else.
 */
function realpathWherePossible(path: string): string {
  let existing = path
  const rest: string[] = []

  while (!existsSync(existing)) {
    const parent = dirname(existing)
    if (parent === existing) return path
    rest.unshift(basename(existing))
    existing = parent
  }

  try {
    return join(realpathSync(existing), ...rest)
  } catch {
    return path
  }
}

/**
 * Validates a client-supplied path and returns it normalised, relative to its
 * directory, with forward slashes.
 *
 * Rejects null bytes, absolute paths, `..` segments and extensions that are
 * not in `extensions`. This is the whole check for object-storage keys; paths
 * on disk also go through {@link assertSafeFilePath}.
 */
export function normalizeSafePath(
  input: unknown,
  extensions: Set<string>,
  kind: string,
): string {
  if (typeof input !== 'string' || input.length === 0) {
    throw new UnsafePathError(`A ${kind} path is required.`)
  }
  if (input.length > 1024) {
    throw new UnsafePathError(`The ${kind} path is too long.`)
  }
  if (input.includes('\0')) {
    throw new UnsafePathError(`The ${kind} path must not contain null bytes.`)
  }
  if (isAbsolute(input) || /^[a-z]:[\\/]/i.test(input)) {
    throw new UnsafePathError('Absolute paths are not allowed.')
  }

  // Treat both separators as separators: the dashboard may run on Windows,
  // where a backslash in the input would otherwise sneak past the `..` check.
  const segments = input.split(/[\\/]+/)
  if (segments.includes('..')) {
    throw new UnsafePathError(`The ${kind} path must not contain ".." segments.`)
  }

  const relativePath = segments
    .filter((segment) => segment && segment !== '.')
    .join('/')
  if (!relativePath) {
    throw new UnsafePathError(`A ${kind} path is required.`)
  }

  const extension = extname(relativePath).toLowerCase()
  if (!extensions.has(extension)) {
    throw new UnsafePathError(
      `Only ${[...extensions].join(', ')} files are supported here.`,
    )
  }

  return relativePath
}

function assertInsideRoot(contentRoot: string, relativePath: string): string {
  const root = resolve(contentRoot)
  const target = resolve(root, relativePath)
  if (target !== root && !target.startsWith(root + sep)) {
    throw new UnsafePathError('The path escapes the content directory.')
  }

  // The lexical check above can be defeated by a symlink inside the content
  // directory, so compare real paths as well.
  const realRoot = realpathWherePossible(root)
  const realTarget = realpathWherePossible(target)
  if (realTarget !== realRoot && !realTarget.startsWith(realRoot + sep)) {
    throw new UnsafePathError('The path escapes the content directory.')
  }

  return target
}

/**
 * Validates a client-supplied path and returns its absolute location inside
 * `contentRoot`.
 *
 * On top of {@link normalizeSafePath}, rejects paths that resolve outside the
 * directory, also through symlinks.
 */
function assertSafeFilePath(
  contentRoot: string,
  input: unknown,
  extensions: Set<string>,
  kind: string,
): string {
  return assertInsideRoot(contentRoot, normalizeSafePath(input, extensions, kind))
}

/** Validates an editable document path inside `contentRoot`. */
export function assertSafeDocumentPath(
  contentRoot: string,
  input: unknown,
): string {
  return assertSafeFilePath(contentRoot, input, ALLOWED_EXTENSIONS, 'document')
}

/** Validates a media file path inside `contentRoot`. */
export function assertSafeMediaPath(
  contentRoot: string,
  input: unknown,
): string {
  return assertSafeFilePath(contentRoot, input, MEDIA_EXTENSIONS, 'media')
}

/** Validates a media path without touching the filesystem (object-storage keys). */
export function normalizeMediaPath(input: unknown): string {
  return normalizeSafePath(input, MEDIA_EXTENSIONS, 'media')
}

function parseDirectorySegments(input: unknown): string[] {
  if (typeof input !== 'string' || input.length === 0) {
    throw new UnsafePathError('A folder name is required.')
  }
  if (input.length > 512) {
    throw new UnsafePathError('The folder path is too long.')
  }
  if (input.includes('\0')) {
    throw new UnsafePathError('The folder path must not contain null bytes.')
  }
  if (isAbsolute(input) || /^[a-z]:[\\/]/i.test(input)) {
    throw new UnsafePathError('Absolute paths are not allowed.')
  }

  const rawSegments = input.split(/[\\/]+/)
  const segments: string[] = []
  for (const raw of rawSegments) {
    const segment = raw.trim()
    if (!segment || segment === '.') continue
    if (segment === '..') {
      throw new UnsafePathError('The folder path must not contain ".." segments.')
    }
    if (segment.startsWith('.')) {
      throw new UnsafePathError('Hidden folder names starting with "." are not allowed.')
    }
    segments.push(segment)
  }

  if (!segments.length) {
    throw new UnsafePathError('A folder name is required.')
  }
  return segments
}

/**
 * Validates and slugifies a client-supplied media folder path (e.g.
 * `Naming Folder` → `naming-folder`, `Blog / 2026 Hero` → `blog/2026-hero`),
 * rejecting traversal segments, absolute paths, and dot-prefixed segments.
 */
export function normalizeMediaDirectory(input: unknown): string {
  const segments = parseDirectorySegments(input).map((segment) => {
    const slug = segment
      .normalize('NFKD')
      .replace(/[\u0300-\u036F]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80)
      .replace(/-+$/, '')
    if (!slug) {
      throw new UnsafePathError('Folder names must include letters or numbers.')
    }
    return slug
  })
  return segments.join('/')
}

/**
 * Validates an existing media folder path without altering spaces or casing,
 * so legacy folders (e.g. `naming folder`) can still be renamed or deleted.
 */
export function normalizeExistingMediaDirectory(input: unknown): string {
  return parseDirectorySegments(input).join('/')
}

/** Validates a media folder path inside `contentRoot`, including through symlinks. */
export function assertSafeMediaDirectory(
  contentRoot: string,
  input: unknown,
): string {
  return assertInsideRoot(contentRoot, normalizeMediaDirectory(input))
}

/** Validates an existing media folder path inside `contentRoot` without slugifying it. */
export function assertSafeExistingMediaDirectory(
  contentRoot: string,
  input: unknown,
): string {
  return assertInsideRoot(contentRoot, normalizeExistingMediaDirectory(input))
}
