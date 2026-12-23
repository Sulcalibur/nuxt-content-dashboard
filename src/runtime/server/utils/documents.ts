import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, relative, resolve, sep } from 'node:path'
import { createError, getRouterParam } from 'h3'
import type { H3Event } from 'h3'
import { parse as parseYaml } from 'yaml'
import { contentFiles } from './fs'
import { ALLOWED_EXTENSIONS, assertSafeDocumentPath } from './path-safety'

/** Converts an absolute path into a forward-slash path relative to `root`. */
export function toContentPath(root: string, filePath: string): string {
  return relative(root, filePath).split(sep).join('/')
}

/** Lists every editable document under `contentDir` as a relative path. */
export async function listContentDocuments(contentDir: string): Promise<string[]> {
  const root = resolve(contentDir)
  const documents = (await contentFiles(contentDir))
    .filter((file) => ALLOWED_EXTENSIONS.has(extname(file).toLowerCase()))
    .map((file) => toContentPath(root, file))
  return documents.sort((a, b) => a.localeCompare(b))
}

export interface ContentDocumentMeta {
  path: string
  title?: string
  description?: string
  date?: string
  draft?: boolean
  image?: string
}

function asText(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed || undefined
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10)
  }
  return undefined
}

function extractDocumentMeta(path: string, source: string): ContentDocumentMeta {
  const meta: ContentDocumentMeta = { path }
  const ext = extname(path).toLowerCase()
  let data: Record<string, unknown> | null = null

  try {
    if (ext === '.json') {
      const parsed = JSON.parse(source) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>
      }
    } else if (ext === '.md' || ext === '.mdx') {
      const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)
      if (match?.[1]) {
        const parsed = parseYaml(match[1]) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>
        }
      }
    }
  } catch {
    return meta
  }

  if (!data) return meta
  meta.title = asText(data.title) ?? asText(data.name)
  meta.description = asText(data.description)
  meta.date = asText(data.date)
  if (typeof data.draft === 'boolean') meta.draft = data.draft
  meta.image = asText(data.image) ?? asText(data.cover)
  return meta
}

/** Lightweight metadata for every editable document, used by folder views and status filters. */
export async function listContentDocumentMetas(
  contentDir: string,
): Promise<ContentDocumentMeta[]> {
  const root = resolve(contentDir)
  const files = (await contentFiles(contentDir))
    .filter((file) => ALLOWED_EXTENSIONS.has(extname(file).toLowerCase()))
    .sort((a, b) => toContentPath(root, a).localeCompare(toContentPath(root, b)))

  const metas = await Promise.all(
    files.map(async (file) => {
      const path = toContentPath(root, file)
      const source = await readFile(file, 'utf8').catch(() => '')
      return extractDocumentMeta(path, source)
    }),
  )
  return metas
}

/** Finds every document in `contentDir` that references a media URL or path. */
export async function findMediaReferences(
  contentDir: string,
  needles: string[],
): Promise<string[]> {
  const targets = needles.map((item) => item.trim()).filter(Boolean)
  if (!targets.length) return []
  const root = resolve(contentDir)
  const matches: string[] = []

  for (const file of await contentFiles(contentDir)) {
    if (!ALLOWED_EXTENSIONS.has(extname(file).toLowerCase())) continue
    const source = await readFile(file, 'utf8').catch(() => '')
    if (targets.some((target) => source.includes(target))) {
      matches.push(toContentPath(root, file))
    }
  }
  return matches.sort((a, b) => a.localeCompare(b))
}

/**
 * Replaces every literal occurrence of `fromUrl` with `toUrl` across editable
 * documents in `contentDir`, returning the relative paths that changed.
 */
export async function replaceMediaReferences(
  contentDir: string,
  fromUrl: string,
  toUrl: string,
): Promise<string[]> {
  if (!fromUrl || !toUrl || fromUrl === toUrl) return []
  const root = resolve(contentDir)
  const updated: string[] = []

  for (const file of await contentFiles(contentDir)) {
    if (!ALLOWED_EXTENSIONS.has(extname(file).toLowerCase())) continue
    const source = await readFile(file, 'utf8').catch(() => '')
    if (!source.includes(fromUrl)) continue
    const next = source.split(fromUrl).join(toUrl)
    if (next === source) continue
    await writeFile(file, next, 'utf8')
    updated.push(toContentPath(root, file))
  }
  return updated.sort((a, b) => a.localeCompare(b))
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
