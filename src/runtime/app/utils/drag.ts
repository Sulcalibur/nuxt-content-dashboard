/**
 * The payload palette rows put on `DataTransfer` when dragged onto the editor.
 * A custom MIME type keeps ordinary text drags (and file drops) apart from it.
 */
export const DRAG_MIME = 'application/x-nuxt-content-dashboard'

export type DragPayload =
  | { kind: 'insert'; text: string; caret: number }
  | { kind: 'component'; name: string }
  | { kind: 'image' }

export function encodeDragPayload(payload: DragPayload): string {
  return JSON.stringify(payload)
}

/** Parses and validates a drag payload; anything unexpected becomes `null`. */
export function decodeDragPayload(data: string | null | undefined): DragPayload | null {
  if (!data) return null
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>

  if (record.kind === 'insert' && typeof record.text === 'string' && record.text) {
    const length = record.text.length
    const given =
      typeof record.caret === 'number' && Number.isFinite(record.caret)
        ? Math.floor(record.caret)
        : length
    return { kind: 'insert', text: record.text, caret: Math.max(0, Math.min(length, given)) }
  }
  if (record.kind === 'component' && typeof record.name === 'string') {
    const name = record.name.trim()
    if (/^[a-z][\w-]*$/i.test(name)) return { kind: 'component', name }
    return null
  }
  if (record.kind === 'image') return { kind: 'image' }
  return null
}

/** Whether a `DataTransfer` drag carries this module's payload. */
export function hasDragPayload(types: readonly string[] | null | undefined): boolean {
  return types?.includes(DRAG_MIME) ?? false
}
