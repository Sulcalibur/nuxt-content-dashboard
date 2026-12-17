/**
 * Helpers for component prop pickers: turning content document paths into
 * internal site routes and providing a curated searchable set of Lucide icons.
 */

export interface InternalPageOption {
  label: string
  route: string
  group: string
}

export interface IconOption {
  name: string
  label: string
}

/** Curated Lucide icons commonly used in buttons, callouts, and UI blocks. */
export const CURATED_ICONS: IconOption[] = [
  { name: 'i-lucide-arrow-right', label: 'Arrow right' },
  { name: 'i-lucide-arrow-up-right', label: 'External arrow' },
  { name: 'i-lucide-external-link', label: 'External link' },
  { name: 'i-lucide-chevron-right', label: 'Chevron right' },
  { name: 'i-lucide-download', label: 'Download' },
  { name: 'i-lucide-upload', label: 'Upload' },
  { name: 'i-lucide-mail', label: 'Mail' },
  { name: 'i-lucide-send', label: 'Send' },
  { name: 'i-lucide-sparkles', label: 'Sparkles' },
  { name: 'i-lucide-star', label: 'Star' },
  { name: 'i-lucide-heart', label: 'Heart' },
  { name: 'i-lucide-check', label: 'Check' },
  { name: 'i-lucide-plus', label: 'Plus' },
  { name: 'i-lucide-book-open', label: 'Book' },
  { name: 'i-lucide-file-text', label: 'Document' },
  { name: 'i-lucide-camera', label: 'Camera' },
  { name: 'i-lucide-image', label: 'Image' },
  { name: 'i-lucide-play', label: 'Play' },
  { name: 'i-lucide-calendar', label: 'Calendar' },
  { name: 'i-lucide-clock', label: 'Clock' },
  { name: 'i-lucide-map-pin', label: 'Location' },
  { name: 'i-lucide-link', label: 'Link' },
  { name: 'i-lucide-globe', label: 'Globe' },
  { name: 'i-lucide-home', label: 'Home' },
  { name: 'i-lucide-search', label: 'Search' },
  { name: 'i-lucide-user', label: 'User' },
  { name: 'i-lucide-message-circle', label: 'Message' },
  { name: 'i-lucide-share-2', label: 'Share' },
  { name: 'i-lucide-bookmark', label: 'Bookmark' },
  { name: 'i-lucide-rocket', label: 'Rocket' },
  { name: 'i-lucide-zap', label: 'Zap' },
  { name: 'i-lucide-flame', label: 'Flame' },
  { name: 'i-lucide-info', label: 'Info' },
  { name: 'i-lucide-triangle-alert', label: 'Warning' },
  { name: 'i-lucide-shield-check', label: 'Shield' },
  { name: 'i-lucide-code-2', label: 'Code' },
]

export function isLinkProp(name: string): boolean {
  return /^(?:to|href|link|url)$/i.test(name)
}

export function isIconProp(name: string): boolean {
  return /icon$/i.test(name)
}

/**
 * Turns content paths (e.g. `blog/leaving-london.md`) into internal site
 * routes (`/blog/leaving-london`) plus index pages (`/`, `/blog`, etc.).
 */
export function internalRoutesFromDocuments(documents: string[]): InternalPageOption[] {
  const seen = new Set<string>()
  const items: InternalPageOption[] = []

  const add = (route: string, label: string, group: string) => {
    if (seen.has(route)) return
    seen.add(route)
    items.push({ route, label, group })
  }

  add('/', 'Home', 'Pages')

  const folders = new Set<string>()
  for (const path of documents) {
    // Skip non-routable JSON config files like landing/site-settings.json.
    if (/site-settings\.json$/i.test(path)) continue
    const slash = path.indexOf('/')
    if (slash > 0) {
      const folder = path.slice(0, slash)
      if (!folders.has(folder)) {
        folders.add(folder)
        const title = folder.replace(/[-_]+/g, ' ')
        add(`/${folder}`, title.charAt(0).toUpperCase() + title.slice(1), 'Sections')
      }
    }
    const route = `/${path.replace(/\.(?:md|mdx|json|yml|yaml)$/i, '')}`.replace(/\/index$/, '') || '/'
    const slug = route.split('/').filter(Boolean).pop() ?? 'Home'
    const label = slug.replace(/[-_]+/g, ' ')
    const group = slash > 0 ? path.slice(0, slash) : 'Pages'
    add(route, label.charAt(0).toUpperCase() + label.slice(1), group)
  }

  return items
}

/**
 * Returns matching internal site pages as the user types in a link field.
 * External URLs, anchors, empty strings, and exact route matches return `[]`.
 */
export function suggestInternalPages(
  pages: InternalPageOption[],
  rawQuery: unknown,
  limit = 6,
): InternalPageOption[] {
  const query = typeof rawQuery === 'string' ? rawQuery.trim() : ''
  if (!query || /^(?:https?:\/\/|mailto:|tel:|#)/i.test(query)) return []
  const lower = query.toLowerCase()
  if (pages.some((page) => page.route.toLowerCase() === lower)) return []
  return pages
    .filter((page) => `${page.label} ${page.route} ${page.group}`.toLowerCase().includes(lower))
    .slice(0, limit)
}
