import type { PaletteComponent, PaletteProp } from './palette'

/**
 * Reads a Vue single-file component in `components/content/` and works out
 * what the palette needs: the name to write in Markdown, its props and its
 * named slots. The parsing is deliberately light (regular expressions over
 * the source): anything it cannot read is simply not offered, and the block
 * can still be inserted and edited by hand.
 */

/** Props with these names are treated as images, so the form offers the media library. */
const IMAGE_PROP = /^(?:src|image|img|cover|thumbnail|photo|poster)$/

function kebabCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()
}

function resolveComponentIdentity(filePath: string): { name: string; label: string } {
  const rawParts = filePath
    .replace(/\\/g, '/')
    .replace(/\.vue$/i, '')
    .split('/')
    .filter(Boolean)

  const kebabParts = rawParts.map((part) => kebabCase(part)).filter(Boolean)
  const segments: string[] = []
  for (const part of kebabParts) {
    const prev = segments[segments.length - 1]
    // Match Nuxt's component auto-naming: collapse adjacent duplicate folder prefixes
    // (e.g. `blog/BlogCard.vue` -> `blog-card`).
    if (prev && (part === prev || part.startsWith(`${prev}-`))) {
      segments[segments.length - 1] = part
    } else {
      segments.push(part)
    }
  }

  const name = segments.join('-')
  const label =
    rawParts.length === 1 && !rawParts[0]!.includes('-')
      ? rawParts[0]!
      : segments
          .flatMap((seg) => seg.split('-'))
          .filter(Boolean)
          .map((word) => word[0]!.toUpperCase() + word.slice(1))
          .join('')

  return { name, label }
}

function propType(
  name: string,
  type: string,
): Pick<PaletteProp, 'type' | 'options'> {
  const members = type
    .split('|')
    .map((member) => member.trim())
    .filter((member) => member && member !== 'undefined' && member !== 'null')

  // A union of string literals becomes a select.
  const literals = members.map((member) => /^'([^']*)'$|^"([^"]*)"$/.exec(member))
  if (members.length > 1 && literals.every(Boolean)) {
    return {
      type: 'string',
      options: literals.map((match) => match![1] ?? match![2] ?? ''),
    }
  }

  const text = members.join('|')
  if (/^(?:string|String)$/.test(text)) {
    return { type: IMAGE_PROP.test(name) ? 'image' : 'string' }
  }
  if (/^(?:number|Number)$/.test(text)) return { type: 'number' }
  if (/^(?:boolean|Boolean)$/.test(text)) return { type: 'boolean' }
  return { type: 'json' }
}

/** `defineProps<{ title: string; count?: number }>()` */
function parseTypeProps(body: string): PaletteProp[] {
  const props: PaletteProp[] = []
  for (const match of body.matchAll(/(\w+)(\?)?\s*:\s*([^;\n]+)/g)) {
    const [, name, optional, type] = match
    if (!name || !type) continue
    // `x: string | undefined` is optional too.
    const nullable = /\b(?:undefined|null)\b/.test(type)
    props.push({ name, required: !optional && !nullable, ...propType(name, type) })
  }
  return props
}

/** `defineProps({ title: { type: String, required: true }, count: Number })` */
function parseRuntimeProps(body: string): PaletteProp[] {
  const props: PaletteProp[] = []
  const member =
    /(\w+)\s*:\s*(?:\{\s*type\s*:\s*([A-Za-z]+)\b([^}]*)\}|([A-Za-z]+)\b)/g
  for (const match of body.matchAll(member)) {
    const [, name, declared, rest, shorthand] = match
    if (!name) continue
    props.push({
      name,
      required: /required\s*:\s*true/.test(rest ?? ''),
      ...propType(name, declared ?? shorthand ?? 'String'),
    })
  }
  return props
}

function parseSlots(template: string): { slots: string[]; hasDefaultSlot: boolean } {
  const slots: string[] = []
  let hasDefaultSlot = false

  const addSlot = (slotName?: string) => {
    if (!slotName || slotName === 'default') {
      hasDefaultSlot = true
      return
    }
    if (!slots.includes(slotName)) slots.push(slotName)
  }

  for (const match of template.matchAll(/<slot\b([^>]*)>/gi)) {
    const attrs = match[1] ?? ''
    const name = /\bname\s*=\s*["']([^"']+)["']/.exec(attrs)?.[1]
    addSlot(name)
  }

  for (const match of template.matchAll(/<(?:ContentSlot|content-slot|MDCSlot|mdc-slot)\b([^>]*)>/g)) {
    const attrs = match[1] ?? ''
    const useSlot =
      /:use\s*=\s*["']\$slots\s*\.\s*([A-Za-z_][\w-]*)["']/.exec(attrs)?.[1] ??
      /:use\s*=\s*["']\$slots\[['"]([^'"]+)['"]\]["']/.exec(attrs)?.[1]
    const nameAttr = /\bname\s*=\s*["']([^"']+)["']/.exec(attrs)?.[1]
    addSlot(useSlot ?? nameAttr)
  }

  return { slots, hasDefaultSlot }
}

/** The palette entry for one component file (filename or path relative to `components/content/`). */
export function parseComponentSource(
  fileName: string,
  source: string,
): Omit<PaletteComponent, 'source'> {
  const { name, label } = resolveComponentIdentity(fileName)
  const scripts = [
    ...source.matchAll(
      /<script(?<attributes>\s[^>]*)?>(?<code>[\s\S]*?)<\/script>/g,
    ),
  ]
  const setup = scripts.find((match) =>
    /(?:^|\s)setup(?:\s|=|$)/.test(match.groups?.attributes ?? ''),
  )
  const script = setup?.groups?.code ?? ''
  const template = source
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')

  const typeProps = /defineProps\s*<\s*\{([\s\S]*?)\}\s*>\s*\(/.exec(script)?.[1]
  const runtimeProps = /defineProps\s*\(\s*\{([\s\S]*?)\}\s*\)/.exec(script)?.[1]
  const { slots, hasDefaultSlot } = parseSlots(template)

  return {
    name,
    label,
    props: typeProps
      ? parseTypeProps(typeProps)
      : runtimeProps
        ? parseRuntimeProps(runtimeProps)
        : [],
    slots,
    hasDefaultSlot,
  }
}
