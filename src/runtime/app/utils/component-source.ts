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

function parseSlots(template: string): string[] {
  const slots: string[] = []
  for (const match of template.matchAll(/<slot(\s[^>]*)?>/g)) {
    const name = /name\s*=\s*["']([^"']+)["']/.exec(match[1] ?? '')?.[1]
    if (name && name !== 'default' && !slots.includes(name)) slots.push(name)
  }
  return slots
}

/** The palette entry for one component file. */
export function parseComponentSource(
  fileName: string,
  source: string,
): Omit<PaletteComponent, 'source'> {
  const base = fileName.replace(/\.vue$/i, '')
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

  return {
    name: kebabCase(base),
    label: base,
    props: typeProps
      ? parseTypeProps(typeProps)
      : runtimeProps
        ? parseRuntimeProps(runtimeProps)
        : [],
    slots: parseSlots(template),
  }
}
