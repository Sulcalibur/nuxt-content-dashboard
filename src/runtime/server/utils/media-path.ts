import { extname } from 'node:path'

const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
}

/**
 * A safe, lowercase file name: `My Photo (1).JPG` becomes `my-photo-1.jpg`.
 * The extension is kept (and lowercased) so the allow-list can reject it.
 */
export function sanitizeMediaName(filename: string): string {
  // A client filename may carry a path; keep only its last segment.
  const name = filename.split(/[\\/]/).filter(Boolean).at(-1) ?? ''
  const extension = extname(name).toLowerCase()
  const base = name.slice(0, name.length - extname(name).length)
  const slug = base
    .normalize('NFKD')
    .replace(/[\u0300-\u036F]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '')
  return `${slug || 'file'}${extension}`
}

/** MIME type for a media path, from its extension. */
export function mediaContentType(path: string): string {
  return CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * Public URL of a media path: the destination's base URL, then the path with
 * each segment encoded. Works for a site-relative prefix (`/uploads`) and for
 * an absolute one (`https://media.example.com`).
 */
export function mediaPublicUrl(base: string, path: string): string {
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  return `${base.replace(/\/+$/, '')}/${encoded}`
}

/**
 * The first free path in a destination: `photos/cat.png`, then
 * `photos/cat-2.png`, and so on. `path` must already be validated; only the
 * file name changes.
 */
export async function uniqueMediaPath(
  path: string,
  exists: (candidate: string) => Promise<boolean>,
): Promise<string> {
  const slash = path.lastIndexOf('/')
  const directory = slash === -1 ? '' : path.slice(0, slash + 1)
  const name = slash === -1 ? path : path.slice(slash + 1)
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const extension = dot > 0 ? name.slice(dot) : ''

  for (let index = 1; index <= 100; index++) {
    const candidate = `${directory}${base}${index === 1 ? '' : `-${index}`}${extension}`
    if (!(await exists(candidate))) return candidate
  }
  throw new Error(`Could not find a free file name for ${path}.`)
}
