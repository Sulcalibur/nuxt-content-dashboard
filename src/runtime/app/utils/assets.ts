/**
 * Presentation helpers for the media library and for inserting an asset into
 * a document. Pure, so they are unit tested without a browser.
 */

export type AssetKind = 'image' | 'pdf' | 'audio' | 'video' | 'archive' | 'file'

const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'svg',
  'bmp',
  'ico',
])
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'])
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv'])
const ARCHIVE_EXTENSIONS = new Set(['zip', 'tar', 'gz', 'tgz', 'rar', '7z'])

const ASSET_ICONS: Record<AssetKind, string> = {
  image: 'i-lucide-image',
  pdf: 'i-lucide-file-text',
  audio: 'i-lucide-music',
  video: 'i-lucide-video',
  archive: 'i-lucide-file-archive',
  file: 'i-lucide-file',
}

/** The file name of a path: `photos/test.png` → `test.png`. */
export function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/** Lower-case extension without the dot; empty when there is none. */
export function fileExtension(path: string): string {
  const name = fileName(path)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export function isImagePath(path: string): boolean {
  return IMAGE_EXTENSIONS.has(fileExtension(path))
}

/** Whether a URL (query string and hash ignored) names an image file. */
export function isImageUrl(url: string): boolean {
  return isImagePath((url.split(/[?#]/)[0] ?? '').trim())
}

export function assetKind(path: string): AssetKind {
  const extension = fileExtension(path)
  if (IMAGE_EXTENSIONS.has(extension)) return 'image'
  if (extension === 'pdf') return 'pdf'
  if (AUDIO_EXTENSIONS.has(extension)) return 'audio'
  if (VIDEO_EXTENSIONS.has(extension)) return 'video'
  if (ARCHIVE_EXTENSIONS.has(extension)) return 'archive'
  return 'file'
}

/** Icon name shown for an asset that cannot be previewed as an image. */
export function assetIcon(path: string): string {
  return ASSET_ICONS[assetKind(path)]
}

export interface AssetMarkdownOptions {
  /** Descriptive alt text for screen readers. */
  alt?: string
  /** Marks an image as decorative (`![](url)` so screen readers skip it). */
  decorative?: boolean
  /** Optional Markdown title attribute (`![alt](url "title")`). */
  title?: string
}

/** Turns a filename like `sunset-over-london.jpg` into `"Sunset over london"`. */
export function suggestImageAlt(path: string): string {
  const name = fileName(path)
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const words = stem.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!words) return ''
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * Markdown for an asset: an image tag for pictures, a link for anything else.
 * `caret` is the offset where the cursor belongs after the text is inserted.
 */
export function assetMarkdown(
  asset: { url: string; path: string },
  options?: AssetMarkdownOptions,
): {
  text: string
  caret: number
} {
  const name = fileName(asset.path) || asset.url
  if (!isImagePath(asset.path)) {
    const text = `[${name}](${asset.url})`
    return { text, caret: text.length }
  }
  const rawAlt = options?.decorative
    ? ''
    : (options?.alt !== undefined ? options.alt.trim() : name)
  const safeAlt = rawAlt.replace(/\]/g, '\\]')
  const rawTitle = options?.title?.trim() ?? ''
  const titlePart = rawTitle ? ` "${rawTitle.replace(/"/g, '\\"')}"` : ''
  const text = `![${safeAlt}](${asset.url}${titlePart})`
  return { text, caret: text.length }
}
