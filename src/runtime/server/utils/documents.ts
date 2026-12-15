import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { createError, getRouterParam } from 'h3'
import type { H3Event } from 'h3'
import {
  ALLOWED_EXTENSIONS,
  MEDIA_EXTENSIONS,
  assertSafeDocumentPath,
  assertSafeMediaPath,
} from './path-safety'

/** Converts an absolute path into a forward-slash path relative to `root`. */
export function toContentPath(root: string, filePath: string): string {
  return relative(root, filePath).split(sep).join('/')
}

/** Every visible file under `directory`, as absolute paths. */
async function walkFiles(directory: string, out: string[]): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    () => [],
  )
  for (const entry of entries) {
    // Hidden files and directories (.git, .data, editor leftovers) are skipped.
    if (entry.name.startsWith('.')) continue
    const entryPath = join(directory, entry.name)
    if (entry.isDirectory()) {
      await walkFiles(entryPath, out)
    } else if (entry.isFile()) {
      out.push(entryPath)
    }
  }
}

async function contentFiles(contentDir: string): Promise<string[]> {
  const files: string[] = []
  await walkFiles(resolve(contentDir), files)
  return files
}

/** Lists every editable document under `contentDir` as a relative path. */
export async function listContentDocuments(contentDir: string): Promise<string[]> {
  const root = resolve(contentDir)
  const documents = (await contentFiles(contentDir))
    .filter((file) => ALLOWED_EXTENSIONS.has(extname(file).toLowerCase()))
    .map((file) => toContentPath(root, file))
  return documents.sort((a, b) => a.localeCompare(b))
}

export interface ContentMediaFile {
  path: string
  size: number
}

/** Lists every media file under `contentDir` as a relative path. */
export async function listContentMedia(contentDir: string): Promise<ContentMediaFile[]> {
  const root = resolve(contentDir)
  const media = await Promise.all(
    (await contentFiles(contentDir))
      .filter((file) => MEDIA_EXTENSIONS.has(extname(file).toLowerCase()))
      .map(async (file) => ({
        path: toContentPath(root, file),
        size: (await stat(file)).size,
      })),
  )
  return media.sort((a, b) => a.path.localeCompare(b.path))
}

export interface ContentSearchMatch {
  path: string
  /** 1-based line number of the match. */
  line: number
  /** The matched line, trimmed and clipped. */
  text: string
}

/**
 * Case-insensitive full-text search across the editable documents. Reads the
 * files directly (not the Nuxt Content database) so it also works for drafts
 * and files the site does not index.
 */
export async function searchContentDocuments(
  contentDir: string,
  query: string,
  limit = 50,
): Promise<ContentSearchMatch[]> {
  const root = resolve(contentDir)
  const needle = query.toLowerCase()
  const matches: ContentSearchMatch[] = []

  for (const file of await contentFiles(contentDir)) {
    if (matches.length >= limit) break
    if (!ALLOWED_EXTENSIONS.has(extname(file).toLowerCase())) continue
    const source = await readFile(file, 'utf8').catch(() => '')
    if (!source.toLowerCase().includes(needle)) continue
    const lines = source.split(/\r?\n/)
    for (let index = 0; index < lines.length && matches.length < limit; index++) {
      const text = lines[index] ?? ''
      if (text.toLowerCase().includes(needle)) {
        matches.push({
          path: toContentPath(root, file),
          line: index + 1,
          text: text.trim().slice(0, 200),
        })
      }
    }
  }

  return matches
}

export async function contentDocumentExists(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile()
  } catch {
    return false
  }
}

export function readContentDocument(filePath: string): Promise<string> {
  return readFile(filePath, 'utf8')
}

export async function writeContentDocument(
  filePath: string,
  content: string,
): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  await writeFile(filePath, content, 'utf8')
}

/** Writes a binary media file, creating its directory when needed. */
export async function writeContentMedia(
  filePath: string,
  data: Uint8Array,
): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  await writeFile(filePath, data)
}

/**
 * The catch-all routes are registered as `**:path`, so Nitro exposes the
 * matched segments as the `path` router param.
 */
export function documentPathParam(event: H3Event): string {
  return getRouterParam(event, 'path') ?? ''
}

/** Turns an unsafe path into a 403 instead of an internal error. */
export function safeDocumentPath(contentDir: string, path: string): string {
  try {
    return assertSafeDocumentPath(contentDir, path)
  } catch (error) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: (error as Error).message,
    })
  }
}

/** Same as {@link safeDocumentPath}, for media files. */
export function safeMediaPath(contentDir: string, path: string): string {
  try {
    return assertSafeMediaPath(contentDir, path)
  } catch (error) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: (error as Error).message,
    })
  }
}
