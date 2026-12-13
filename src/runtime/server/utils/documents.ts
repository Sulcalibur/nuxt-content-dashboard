import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { createError, getRouterParam } from 'h3'
import type { H3Event } from 'h3'
import { ALLOWED_EXTENSIONS, assertSafeDocumentPath } from './path-safety'

/** Converts an absolute path into a forward-slash path relative to `root`. */
export function toContentPath(root: string, filePath: string): string {
  return relative(root, filePath).split(sep).join('/')
}

/** Lists every editable document under `contentDir` as a relative path. */
export async function listContentDocuments(contentDir: string): Promise<string[]> {
  const root = resolve(contentDir)
  const documents: string[] = []

  async function walk(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true }).catch(
      () => [],
    )
    for (const entry of entries) {
      // Hidden files and directories (.git, .data, editor leftovers) are never documents.
      if (entry.name.startsWith('.')) continue
      const entryPath = join(directory, entry.name)
      if (entry.isDirectory()) {
        await walk(entryPath)
      } else if (
        entry.isFile() &&
        ALLOWED_EXTENSIONS.has(extname(entry.name).toLowerCase())
      ) {
        documents.push(toContentPath(root, entryPath))
      }
    }
  }

  await walk(root)
  return documents.sort((a, b) => a.localeCompare(b))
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
