import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  PAGE_TYPE_ID,
  humanizeKey,
  matchPageType,
  resolvePageTypes,
  type PageFieldOptions,
  type PageTypeOptions,
} from './runtime/app/utils/page-types'

const IGNORED_PAGE_DIRS = new Set(['admin', 'api'])
const DYNAMIC_VUE_FILE = /^\[.*\]\.vue$/

function kebabCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()
}

async function isDirectory(path: string): Promise<boolean> {
  return stat(path)
    .then((entry) => entry.isDirectory())
    .catch(() => false)
}

async function hasDynamicRoute(directory: string): Promise<boolean> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  return entries.some((entry) => entry.isFile() && DYNAMIC_VUE_FILE.test(entry.name))
}

async function detectSectionFormat(
  contentSectionDir: string,
): Promise<'json' | 'markdown'> {
  const entries = await readdir(contentSectionDir, { withFileTypes: true }).catch(() => [])
  const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name.toLowerCase())
  const hasJson = files.some((name) => name.endsWith('.json'))
  const hasMarkdown = files.some((name) => name.endsWith('.md') || name.endsWith('.mdx'))
  return hasJson && !hasMarkdown ? 'json' : 'markdown'
}

/**
 * Discovers Nuxt layout names from each layer's `layouts/` directory, keeping
 * `default` first (when present) followed by the rest alphabetically.
 */
export async function discoverLayouts(srcDirs: string[]): Promise<string[]> {
  const layouts = new Set<string>()

  for (const srcDir of srcDirs) {
    const directory = join(srcDir, 'layouts')
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isFile()) continue
      if (entry.name.startsWith('.') || entry.name.startsWith('_')) continue
      if (!entry.name.endsWith('.vue')) continue
      const name = kebabCase(entry.name.slice(0, -'.vue'.length))
      if (name) layouts.add(name)
    }
  }

  return [...layouts].sort((a, b) => {
    if (a === 'default') return -1
    if (b === 'default') return 1
    return a.localeCompare(b)
  })
}

/**
 * Discovers section blueprints from subdirectories in Nuxt's `pages/` directory
 * when they define a dynamic route (e.g. `[slug].vue` or `[...slug].vue`) or
 * match an existing content folder under `contentDir`.
 */
export async function discoverPageTypes(
  srcDirs: string[],
  contentDir: string,
  layouts: string[] = [],
): Promise<Record<string, PageTypeOptions>> {
  const discovered = new Map<string, PageTypeOptions>()

  for (const srcDir of srcDirs) {
    const pagesDir = join(srcDir, 'pages')
    const entries = await readdir(pagesDir, { withFileTypes: true }).catch(() => [])

    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const rawName = entry.name
      if (
        rawName.startsWith('.') ||
        rawName.startsWith('_') ||
        rawName.startsWith('[') ||
        IGNORED_PAGE_DIRS.has(rawName.toLowerCase())
      ) {
        continue
      }

      const id = rawName.toLowerCase()
      if (!PAGE_TYPE_ID.test(id) || discovered.has(id)) continue

      const pageSectionDir = join(pagesDir, rawName)
      const contentSectionDir = join(contentDir, rawName)
      const [dynamic, contentExists] = await Promise.all([
        hasDynamicRoute(pageSectionDir),
        isDirectory(contentSectionDir),
      ])
      if (!dynamic && !contentExists) continue

      const format = contentExists
        ? await detectSectionFormat(contentSectionDir)
        : 'markdown'

      if (format === 'json') {
        discovered.set(id, {
          label: humanizeKey(id),
          icon: 'i-lucide-braces',
          match: [`${id}/*.json`],
          editorLayout: 'form',
          draftField: false,
          create: {
            path: `${id}/{slug}.json`,
            content: '{\n  "title": "{title}",\n  "slug": "{slug}"\n}\n',
          },
          fields: {
            title: { required: true },
            slug: {},
            description: { type: 'textarea' },
          },
        })
        continue
      }

      const fields: Record<string, PageFieldOptions> = {
        title: { required: true },
        description: { type: 'textarea' },
        date: { type: 'date' },
        draft: { type: 'toggle', help: 'Drafts stay out of the published site.' },
      }
      if (layouts.length > 1) {
        fields.layout = { label: 'Layout', type: 'select', options: layouts }
      }

      discovered.set(id, {
        label: humanizeKey(id),
        icon: 'i-lucide-file-text',
        match: [`${id}/**/*.md`],
        editorLayout: 'editorial',
        create: {
          path: `${id}/{slug}.md`,
          frontmatter: {
            title: '{title}',
            date: '{today}',
            draft: true,
          },
          body: '# {title}\n',
        },
        fields,
      })
    }
  }

  return Object.fromEntries(
    [...discovered.entries()].sort(([a], [b]) => a.localeCompare(b)),
  )
}

/**
 * Merges auto-discovered page types with explicit `contentDashboard.types`.
 * Explicit entries keep their order and always win; discovered sections whose
 * id or sample path is already matched by a configured type are skipped.
 */
export function mergeDiscoveredPageTypes(
  discovered: Record<string, PageTypeOptions>,
  configured: Record<string, PageTypeOptions> | undefined,
): Record<string, PageTypeOptions> {
  const merged: Record<string, PageTypeOptions> = { ...configured }
  const resolvedConfigured = resolvePageTypes(configured)

  for (const [id, entry] of Object.entries(discovered)) {
    if (Object.prototype.hasOwnProperty.call(merged, id)) continue
    const samplePath = entry.match?.[0]?.endsWith('.json')
      ? `${id}/sample.json`
      : `${id}/sample.md`
    if (matchPageType(samplePath, resolvedConfigured)) continue
    merged[id] = entry
  }

  return merged
}
