import { createHash } from 'node:crypto'

/** Content version used for optimistic concurrency between editor and disk. */
export function contentVersion(content: string): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 16)
}
