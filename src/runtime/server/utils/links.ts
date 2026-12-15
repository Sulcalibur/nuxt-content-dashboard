import { stat } from 'node:fs/promises'
import { extname, join, posix } from 'node:path'
import { contentFiles } from './fs'
import { ALLOWED_EXTENSIONS } from './path-safety'
import type { ResolvedMediaDestination } from './media-config'

/** A link or image in a document that does not resolve. */
export interface ContentLinkProblem {
  /** 1-based line number. */
  line: number
  kind: 'link' | 'image'
  target: string
  message: string
}

interface ContentReference {
  line: number
  kind: 'link' | 'image'
  target: string
}

/** Frontmatter keys whose value is an image. */
const FRONTMATTER_IMAGE = /^(?:image|cover|thumbnail|photo|src)\s*:\s*['"]?([^'"\s#]+)/
const MARKDOWN = /(!?)\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g
const ATTRIBUTE = /\b(src|href)\s*=\s*["']([^"']+)["']/g
/** Any attribute or MDC prop whose value is an image file. */
const IMAGE_ATTRIBUTE = /\b[\w-]+\s*=\s*["']([^"']+\.(?:png|jpe?g|gif|webp|avif|svg))["']/gi
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i

function add(references: ContentReference[], line: number, kind: 'link' | 'image', target: string) {
  if (!target || EXTERNAL.test(target)) return
  const reference = { line, kind, target }
  // The same target can match more than one pattern.
  if (!references.some((entry) => entry.line === line && entry.kind === kind && entry.target === target)) {
    references.push(reference)
  }
}

/** Every internal link and image reference in a Markdown document. */
export function findContentReferences(content: string): ContentReference[] {
  const references: ContentReference[] = []
  let fence: string | null = null
  let inFrontmatter = false

  content.split('\n').forEach((text, index) => {
    const line = index + 1

    if (line === 1 && /^---\s*$/.test(text)) {
      inFrontmatter = true
      return
    }
    if (inFrontmatter) {
      if (/^---\s*$/.test(text)) inFrontmatter = false
      else {
        const image = FRONTMATTER_IMAGE.exec(text)
        if (image?.[1]) add(references, line, 'image', image[1])
      }
      return
    }

    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(text)
    if (fenceMatch) {
      const char = fenceMatch[1]![0]!
      if (fence === null) fence = char
      else if (char === fence) fence = null
      return
    }
    if (fence !== null) return

    for (const match of text.matchAll(MARKDOWN)) {
      const target = match[2]
      if (target) add(references, line, match[1] ? 'image' : 'link', target)
    }
    for (const match of text.matchAll(ATTRIBUTE)) {
      const target = match[2]
      if (target) add(references, line, match[1] === 'src' ? 'image' : 'link', target)
    }
    for (const match of text.matchAll(IMAGE_ATTRIBUTE)) {
      const target = match[1]
      if (target) add(references, line, 'image', target)
    }
  })

  return references
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

/** File paths in `contentDir` that serve the route `/blog/post`. */
function documentCandidates(route: string): string[] {
  const path = route.replace(/^\/+|\/+$/g, '') || 'index'
  const candidates: string[] = []
  for (const extension of ALLOWED_EXTENSIONS) {
    candidates.push(`${path}${extension}`, `${path}/index${extension}`)
  }
  return candidates
}

/**
 * A route that is a directory of documents (a blog index, a category listing)
 * is usually served by an app page, so it is not reported as missing.
 */
async function hasDocuments(directory: string): Promise<boolean> {
  const files = await contentFiles(directory)
  return files.some((file) => ALLOWED_EXTENSIONS.has(extname(file).toLowerCase()))
}

/**
 * Resolves a reference against the documents and the local media
 * destinations. External links and images outside the configured
 * destinations are left alone: the dashboard cannot know whether they exist.
 */
export async function checkContentReferences(options: {
  /** The document text to check. */
  content: string
  /** Path of the document inside the content directory, for relative links. */
  path: string
  contentDir: string
  destinations: ResolvedMediaDestination[]
}): Promise<ContentLinkProblem[]> {
  const problems: ContentLinkProblem[] = []
  const local = options.destinations.filter(
    (destination) => destination.driver === 'local',
  )
  const directory = posix.dirname(options.path)

  for (const reference of findContentReferences(options.content)) {
    // A fragment or query does not change which file is meant.
    const target = reference.target.split('#')[0]!.split('?')[0]!
    if (!target) continue

    if (reference.kind === 'image') {
      const destination = local.find(
        (entry) =>
          entry.publicPath === '/' || target.startsWith(`${entry.publicPath}/`),
      )
      if (!destination) continue
      const relative = destination.publicPath === '/' ? target.slice(1) : target.slice(destination.publicPath.length + 1)
      if (!(await isFile(join(destination.dir, ...relative.split('/'))))) {
        problems.push({
          ...reference,
          message: `image ${target} is not in the media library`,
        })
      }
      continue
    }

    const route = target.startsWith('/')
      ? target
      : posix.normalize(posix.join(directory === '.' ? '' : directory, target))
    // A relative link that climbs out of the content directory is not ours to check.
    if (route.startsWith('..')) continue
    const exists = await Promise.all([
      ...documentCandidates(route).map((candidate) =>
        isFile(join(options.contentDir, ...candidate.split('/'))),
      ),
      hasDocuments(join(options.contentDir, ...route.replace(/^\/+/, '').split('/'))),
    ])
    if (!exists.some(Boolean)) {
      problems.push({
        ...reference,
        message: `link ${target} has no document`,
      })
    }
  }

  return problems.sort((a, b) => a.line - b.line)
}

/** True when a path names an SVG, the one upload type with a script risk. */
export function isSvgPath(path: string): boolean {
  return extname(path).toLowerCase() === '.svg'
}
