import type { PaletteComponent } from './palette'

export type PaletteValue = string | number | boolean

/** A problem the editor points out in a Markdown document. */
export interface MdcProblem {
  /** 1-based line number. */
  line: number
  kind: 'unclosed' | 'unknown'
  message: string
}

/**
 * The MDC block for a palette entry, and where to put the caret inside it.
 * Empty values are left out; a named slot with no text gets a blank line.
 */
export function componentBlock(
  entry: PaletteComponent,
  values: Record<string, PaletteValue>,
  slotValues: Record<string, string>,
): { text: string; caret: number } {
  const props = entry.props
    .map((prop) => {
      const value = values[prop.name]
      if (value === undefined || value === null || value === '' || value === false) {
        return ''
      }
      if (prop.type === 'boolean') return prop.name
      if (prop.type === 'number') {
        const number = Number(value)
        return Number.isFinite(number) ? `${prop.name}=${number}` : ''
      }
      if (prop.type === 'json') {
        // A JSON string is passed in single quotes; a quote inside it becomes
        // a JSON escape so the string stays valid.
        return `:${prop.name}='${String(value).replace(/'/g, '\\u0027')}'`
      }
      const text = String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      return `${prop.name}="${text}"`
    })
    .filter(Boolean)
    .join(' ')

  const header = `::${entry.name}${props ? `{${props}}` : ''}`
  const lines = [header]
  let caret = header.length + 1

  if (entry.slots.length) {
    entry.slots.forEach((slot, index) => {
      // A blank line separates one slot from the next.
      if (index > 0) lines.push('')
      lines.push(`#${slot}`)
      const text = slotValues[slot]?.trim() || ''
      lines.push(text)
      // The caret goes to the end of the first slot's text.
      if (index === 0) caret = lines.join('\n').length
      // Keep the closing marker off a line that has text on it.
      if (text && index === entry.slots.length - 1) lines.push('')
    })
  } else {
    lines.push('')
  }
  lines.push('::')

  return { text: `${lines.join('\n')}\n`, caret }
}

/**
 * Finds MDC block problems in a document: components that are never closed,
 * closing markers with nothing to close, and component names the palette does
 * not know. Fenced code blocks are ignored.
 */
export function findMdcProblems(
  content: string,
  knownNames: string[],
): MdcProblem[] {
  const known = new Set(knownNames.map((name) => name.toLowerCase()))
  const problems: MdcProblem[] = []
  const open: Array<{ marker: string; line: number; name: string }> = []
  let fence: string | null = null

  content.split('\n').forEach((text, index) => {
    const line = index + 1

    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(text)
    if (fenceMatch) {
      const char = fenceMatch[1]![0]!
      if (fence === null) fence = char
      else if (char === fence) fence = null
      return
    }
    if (fence !== null) return

    // `::name` opens a block and `::` closes it; `:::` wraps nested blocks.
    const opener = /^(:{2,})([a-z][\w-]*)/i.exec(text)
    if (opener) {
      const [, marker, name] = opener
      open.push({ marker: marker!, line, name: name! })
      if (!known.has(name!.toLowerCase())) {
        problems.push({
          line,
          kind: 'unknown',
          message: `::${name} is not in the component palette`,
        })
      }
      return
    }

    const closer = /^(:{2,})\s*$/.exec(text)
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
