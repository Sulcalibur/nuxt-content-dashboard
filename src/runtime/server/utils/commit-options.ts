/** Per-request commit settings a save may carry. */
export interface CommitRequestOptions {
  /** Commit message; the default `content: <action> <path>` when absent. */
  message?: string
  /** Whether to push after committing; the module's `gitPush` when absent. */
  push?: boolean
  /** Author of the commit, instead of the repository's configured user. */
  author?: { name: string; email: string }
}

const MAX_MESSAGE = 200
const MAX_NAME = 100

/** Control characters would let a value break out of its `git -c key=value` argument. */
function hasControlCharacters(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code < 32 || code === 127) return true
  }
  return false
}

/** A minimal address check: one `@`, a dot in the domain, no spaces. */
function isEmail(value: string): boolean {
  const at = value.indexOf('@')
  const dot = value.lastIndexOf('.')
  return (
    at > 0 &&
    at === value.lastIndexOf('@') &&
    dot > at + 1 &&
    dot < value.length - 1 &&
    !value.includes(' ')
  )
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > max || hasControlCharacters(trimmed)) return null
  return trimmed
}

/**
 * Validates the `message`, `push` and `author` fields of a save body. Fields
 * that are absent stay absent; a field that is present but invalid is an
 * error, so a typo is not silently ignored.
 */
export function readCommitOptions(value: unknown): CommitRequestOptions {
  if (!value || typeof value !== 'object') return {}
  const body = value as Record<string, unknown>
  const options: CommitRequestOptions = {}

  // An empty or blank message means "use the default".
  const blank = typeof body.message === 'string' && !body.message.trim()
  if (body.message !== undefined && body.message !== null && !blank) {
    const message = text(body.message, MAX_MESSAGE)
    if (!message) throw new TypeError(`The commit message must be 1 to ${MAX_MESSAGE} characters, on one line.`)
    options.message = message
  }

  if (body.push !== undefined && body.push !== null) {
    if (typeof body.push !== 'boolean') throw new TypeError('The push option must be true or false.')
    options.push = body.push
  }

  if (body.author !== undefined && body.author !== null) {
    const author = body.author as Record<string, unknown>
    const name = text(author?.name, MAX_NAME)
    const email = text(author?.email, MAX_NAME)
    if (!name || !email || !isEmail(email)) {
      throw new TypeError('The commit author needs a name and an email address.')
    }
    options.author = { name, email }
  }

  return options
}
