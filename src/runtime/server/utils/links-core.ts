export interface ContentReference {
  line: number
  kind: 'link' | 'image'
  target: string
}

const FRONTMATTER_IMAGE = /^(?:image|cover|thumbnail|photo|src)\s*:\s*['"]?([^'"\s#]+)/
const MARKDOWN = /(!?)\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g
const ATTRIBUTE = /\b(src|href)\s*=\s*["']([^"']+)["']/g
const IMAGE_ATTRIBUTE = /\b[\w-]+\s*=\s*["']([^"']+\.(?:png|jpe?g|gif|webp|avif|svg))["']/gi
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i

function add(
  references: ContentReference[],
  line: number,
  kind: 'link' | 'image',
  target: string,
): void {
  if (!target || EXTERNAL.test(target)) return
  if (!references.some((entry) => entry.line === line && entry.kind === kind && entry.target === target)) {
    references.push({ line, kind, target })
  }
}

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
      const character = fenceMatch[1]![0]!
      if (fence === null) fence = character
      else if (fence === character) fence = null
      return
    }
    if (fence) return

    for (const match of text.matchAll(MARKDOWN)) {
      add(references, line, match[1] ? 'image' : 'link', match[2] ?? '')
    }
    for (const match of text.matchAll(ATTRIBUTE)) {
      const target = match[2] ?? ''
      add(references, line, IMAGE_ATTRIBUTE.test(`${match[1]}="${target}"`) ? 'image' : 'link', target)
      IMAGE_ATTRIBUTE.lastIndex = 0
    }
    for (const match of text.matchAll(IMAGE_ATTRIBUTE)) {
      add(references, line, 'image', match[1] ?? '')
    }
  })
  return references
}
