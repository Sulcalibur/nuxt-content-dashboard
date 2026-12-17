import { stringify as stringifyYaml } from 'yaml'
import type { PaletteComponent, PaletteProp } from './palette'

export type PaletteValue = string | number | boolean

/** A problem the editor points out in a Markdown document. */
export interface MdcProblem {
  /** 1-based line number. */
  line: number
  kind: 'unclosed' | 'unknown'
  message: string
}

interface ActiveProp {
  name: string
  type: PaletteProp['type']
  raw: PaletteValue
}

function collectActiveProps(
  entry: PaletteComponent,
  values: Record<string, PaletteValue>,
): ActiveProp[] {
  const result: ActiveProp[] = []
  for (const prop of entry.props) {
    const value = values[prop.name]
    if (value === undefined || value === null || value === '' || value === false) continue
    if (prop.type === 'number') {
      const num = Number(value)
      if (!Number.isFinite(num)) continue
      result.push({ name: prop.name, type: prop.type, raw: num })
      continue
    }
    result.push({ name: prop.name, type: prop.type, raw: value })
  }
  return result
}

function formatInlineProps(activeProps: ActiveProp[]): string {
  return activeProps
    .map((prop) => {
      if (prop.type === 'boolean') return prop.name
      if (prop.type === 'number') return `${prop.name}=${prop.raw}`
      const text = String(prop.raw).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      return `${prop.name}="${text}"`
    })
    .join(' ')
}

function formatYamlPropBlock(activeProps: ActiveProp[]): string[] {
  const obj: Record<string, unknown> = {}
  for (const prop of activeProps) {
    if (prop.type === 'json') {
      const str = String(prop.raw).trim()
      try {
        obj[prop.name] = JSON.parse(str)
      } catch {
        obj[prop.name] = str
      }
    } else {
      obj[prop.name] = prop.raw
    }
  }
  return stringifyYaml(obj).trimEnd().split('\n')
}

/**
 * The MDC snippet for a palette entry, and where to put the caret inside it.
 * - Slot-less components with simple props use inline `:name{...}` syntax.
 * - Components with `json` or multiline props use a YAML `---` prop block.
 * - Components with default/named slots use block `::name ... ::` syntax.
 */
export function componentBlock(
  entry: PaletteComponent,
  values: Record<string, PaletteValue>,
  slotValues: Record<string, string>,
): { text: string; caret: number } {
  const activeProps = collectActiveProps(entry, values)
  const hasDefault = Boolean(entry.hasDefaultSlot)
  const hasNamedSlots = entry.slots.length > 0
  const hasSlots = hasDefault || hasNamedSlots
  const useYamlProps = activeProps.some(
    (prop) => prop.type === 'json' || (typeof prop.raw === 'string' && prop.raw.includes('\n')),
  )

  if (!hasSlots && !useYamlProps) {
    const inlineProps = formatInlineProps(activeProps)
    const header = `:${entry.name}${inlineProps ? `{${inlineProps}}` : ''}`
    return { text: `${header}\n`, caret: header.length }
  }

  const lines: string[] = []
  if (useYamlProps) {
    lines.push(`::${entry.name}`)
    lines.push('---')
    lines.push(...formatYamlPropBlock(activeProps))
    lines.push('---')
  } else {
    const inlineProps = formatInlineProps(activeProps)
    lines.push(`::${entry.name}${inlineProps ? `{${inlineProps}}` : ''}`)
  }

  let caret = lines.join('\n').length

  if (hasNamedSlots) {
    entry.slots.forEach((slot, index) => {
      // A blank line separates one slot from the next.
      if (index > 0) lines.push('')
      lines.push(`#${slot}`)
      const text = slotValues[slot]?.trim() || ''
      lines.push(text)
      // The caret goes to the end of the first slot's text.
      if (index === 0) caret = lines.join('\n').length
      // Keep the closing marker off a line that has text on it.
      if (text && index === entry.slots.length - 1 && !hasDefault) lines.push('')
    })
    if (hasDefault) {
      lines.push('')
      lines.push('#default')
      const defaultText = slotValues.default?.trim() || ''
      lines.push(defaultText)
      if (defaultText) lines.push('')
    }
  } else if (hasDefault) {
    const defaultText = slotValues.default?.trim() || ''
    lines.push(defaultText)
    caret = lines.join('\n').length
    if (defaultText) lines.push('')
  }

  lines.push('::')

  return { text: `${lines.join('\n')}\n`, caret }
}

/**
 * Finds MDC block and inline component problems in a document: components that
 * are never closed, closing markers with nothing to close, and block or inline
 * component names the palette does not know. Fenced and inline code are ignored.
 */
export function findMdcProblems(
  content: string,
  knownNames: string[],
): MdcProblem[] {
  const known = new Set(knownNames.map((name) => name.toLowerCase()))
  const problems: MdcProblem[] = []
  const open: Array<{ marker: string; line: number; name: string }> = []
  let fence: string | null = null
  let expectPropFence = false
  let inPropFence = false

  content.split('\n').forEach((text, index) => {
    const line = index + 1

    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(text)
    if (fenceMatch) {
      const char = fenceMatch[1]![0]!
      if (fence === null) fence = char
      else if (char === fence) fence = null
      expectPropFence = false
      inPropFence = false
      return
    }
    if (fence !== null) return

    if (inPropFence) {
      if (/^\s*---\s*$/.test(text)) inPropFence = false
      return
    }

    if (expectPropFence) {
      if (!text.trim()) return
      expectPropFence = false
      if (/^\s*---\s*$/.test(text)) {
        inPropFence = true
        return
      }
    }

    // `::name` opens a block and `::` closes it; `:::` wraps nested blocks.
    const opener = /^\s*(:{2,})([a-z][\w-]*)/i.exec(text)
    if (opener) {
      const [, marker, name] = opener
      open.push({ marker: marker!, line, name: name! })
      expectPropFence = !text.includes('{')
      if (!known.has(name!.toLowerCase())) {
        problems.push({
          line,
          kind: 'unknown',
          message: `::${name} is not in the component palette`,
        })
      }
      return
    }

    const closer = /^\s*(:{2,})\s*$/.exec(text)
    if (closer) {
      const at = open.findLastIndex((entry) => entry.marker === closer[1])
      if (at === -1) {
        problems.push({
          line,
          kind: 'unclosed',
          message: 'A closing :: has no component to close',
        })
      } else {
        open.splice(at, 1)
      }
      return
    }

    // Inline components `:name{...}` outside inline code spans.
    const withoutCode = text.replace(/`[^`]*`/g, '')
    for (const inlineMatch of withoutCode.matchAll(/(?:^|(?<=[\s(>])):([a-z][\w-]*)(?=\{)/gi)) {
      const inlineName = inlineMatch[1]
      if (inlineName && !known.has(inlineName.toLowerCase())) {
        problems.push({
          line,
          kind: 'unknown',
          message: `:${inlineName} is not in the component palette`,
        })
      }
    }
  })

  for (const entry of open) {
    problems.push({
      line: entry.line,
      kind: 'unclosed',
      message: `::${entry.name} is not closed`,
    })
  }

  return problems.sort((a, b) => a.line - b.line)
}
