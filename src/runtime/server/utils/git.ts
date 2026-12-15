import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { rename, unlink } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** The part of a save the UI reports: how far the change got. */
export interface ContentGitResult {
  committed: boolean
  pushed: boolean
  deployed: boolean
  /** Short SHA of the content commit, when one was made. */
  commit: string | null
  warnings: string[]
}

export interface ContentGitOptions {
  contentDir: string
  gitPush: boolean
  deployHookUrl?: string
  /** Author of the commit, instead of the repository's configured user. */
  author?: { name: string; email: string }
}

interface GitOutput {
  ok: boolean
  /** Process exit code; `1` from `git diff --quiet` means "there are changes". */
  code: number
  stdout: string
  stderr: string
}

async function git(cwd: string, args: string[]): Promise<GitOutput> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      timeout: 20_000,
      maxBuffer: 1024 * 1024,
    })
    return {
      ok: true,
      code: 0,
      stdout: String(stdout).trim(),
      stderr: String(stderr).trim(),
    }
  } catch (error) {
    const failure = error as {
      code?: number | string
      stdout?: string
      stderr?: string
      message?: string
    }
    return {
      ok: false,
      code: typeof failure.code === 'number' ? failure.code : 1,
      stdout: String(failure.stdout ?? '').trim(),
      stderr: String(failure.stderr ?? failure.message ?? '').trim(),
    }
  }
}

/** Nearest ancestor of `startDir` that contains a `.git` entry, if any. */
export function findGitRoot(startDir: string): string | null {
  let directory = resolve(startDir)
  while (true) {
    if (existsSync(join(directory, '.git'))) return directory
    const parent = dirname(directory)
    if (parent === directory) return null
    directory = parent
  }
}

function toGitPath(path: string): string {
  return path.split(sep).join('/')
}

function toRepoPath(gitRoot: string, path: string): string {
  return toGitPath(relative(gitRoot, resolve(path)))
}

function emptyResult(): ContentGitResult {
  return {
    committed: false,
    pushed: false,
    deployed: false,
    commit: null,
    warnings: [],
  }
}

/** The Git outcome of a change that is not in the repository, such as an object-storage upload. */
export function noGitChange(): ContentGitResult {
  return emptyResult()
}

interface CommitOptions {
  /** Existing paths to stage with `git add`. */
  add?: string[]
  /** Tracked paths whose change or deletion to stage with `git add --update`. */
  update?: string[]
  /** Paths used to decide whether anything is staged (defaults to add + update). */
  check?: string[]
  message: string
  gitPush: boolean
  deployHookUrl?: string
  author?: { name: string; email: string }
}

/**
 * Commits the given content change and, when configured and possible, pushes
 * it and triggers the deploy hook. Never throws: every Git failure becomes a
 * warning so the caller keeps the saved file.
 */
async function commitContentPaths(
  gitRoot: string | null,
  options: CommitOptions,
): Promise<ContentGitResult> {
  const result = emptyResult()

  if (!gitRoot) {
    result.warnings.push(
      'The content directory is not inside a Git repository, so the change was saved without a commit.',
    )
    return result
  }

  const add = (options.add ?? []).map((path) => toRepoPath(gitRoot, path))
  const update = (options.update ?? []).map((path) => toRepoPath(gitRoot, path))

  if (add.length) {
    const staged = await git(gitRoot, ['add', '--', ...add])
    if (!staged.ok) {
      result.warnings.push(`Git could not stage the file: ${staged.stderr}`)
    }
  }
  if (update.length) {
    const staged = await git(gitRoot, ['add', '--update', '--', ...update])
    if (!staged.ok) {
      result.warnings.push(`Git could not stage the change: ${staged.stderr}`)
    }
  }

  const check = [...new Set(options.check ?? [...add, ...update])]
  if (!check.length) {
    result.warnings.push('There was nothing to commit.')
    return result
  }

  const diff = await git(gitRoot, ['diff', '--cached', '--quiet', '--', ...check])
  if (diff.ok) {
    result.warnings.push('Nothing to commit: the content did not change.')
    return result
  }
  if (diff.code !== 1) {
    result.warnings.push(`Git could not inspect the staged change: ${diff.stderr}`)
    return result
  }

  // `-c` applies to this one commit only; the repository config is untouched.
  const author = options.author
    ? ['-c', `user.name=${options.author.name}`, '-c', `user.email=${options.author.email}`]
    : []
  const commit = await git(gitRoot, [...author, 'commit', '-m', options.message])
  if (!commit.ok) {
    result.warnings.push(`Git commit failed: ${commit.stderr || commit.stdout}`)
    return result
  }
  result.committed = true

  const revision = await git(gitRoot, ['rev-parse', '--short', 'HEAD'])
  result.commit = revision.ok ? revision.stdout : null

  if (!options.gitPush) return result

  const remotes = await git(gitRoot, ['remote'])
  if (!remotes.ok || !remotes.stdout) {
    result.warnings.push('No Git remote is configured; the commit stays local.')
    return result
  }
  const upstream = await git(gitRoot, [
    'rev-parse',
    '--abbrev-ref',
    '--symbolic-full-name',
    '@{u}',
  ])
  if (!upstream.ok) {
    result.warnings.push('The current branch has no upstream; the commit stays local.')
    return result
  }

  const push = await git(gitRoot, ['push'])
  if (!push.ok) {
    result.warnings.push(`Git push failed: ${push.stderr || push.stdout}`)
    return result
  }
  result.pushed = true

  if (!options.deployHookUrl) return result
  try {
    const response = await fetch(options.deployHookUrl, { method: 'POST' })
    result.deployed = response.ok
    if (!response.ok) {
      result.warnings.push(`The deploy hook answered with HTTP ${response.status}.`)
    }
  } catch (error) {
    result.warnings.push(
      `The deploy hook request failed: ${(error as Error).message}`,
    )
  }
  return result
}

/** Stages and commits a file that was already written to disk. */
export function commitContentChange(
  options: ContentGitOptions & { filePath: string; message: string },
): Promise<ContentGitResult> {
  return commitContentPaths(findGitRoot(options.contentDir), {
    add: [options.filePath],
    message: options.message,
    gitPush: options.gitPush,
    deployHookUrl: options.deployHookUrl,
    author: options.author,
  })
}

/**
 * Moves a document, preferring `git mv` so Git records it as a rename, and
 * commits the result.
 */
export async function moveContentFile(
  options: ContentGitOptions & { from: string; to: string; message: string },
): Promise<ContentGitResult & { moved: boolean }> {
  const gitRoot = findGitRoot(options.contentDir)
  const warnings: string[] = []
  let moved = false
  let movedByGit = false

  if (gitRoot) {
    const result = await git(gitRoot, [
      'mv',
      '--',
      toRepoPath(gitRoot, options.from),
      toRepoPath(gitRoot, options.to),
    ])
    moved = result.ok
    movedByGit = result.ok
    if (!result.ok) warnings.push(`git mv failed: ${result.stderr}`)
  }

  if (!moved) {
    try {
      await rename(options.from, options.to)
      moved = true
    } catch (error) {
      return {
        moved: false,
        ...emptyResult(),
        warnings: [
          ...warnings,
          `Could not move the file: ${(error as Error).message}`,
        ],
      }
    }
  }

  // `git mv` already staged both sides; only the filesystem fallback needs staging.
  const committed = await commitContentPaths(gitRoot, {
    add: movedByGit ? [] : [options.to],
    update: movedByGit ? [] : [options.from],
    check: [options.from, options.to],
    message: options.message,
    gitPush: options.gitPush,
    deployHookUrl: options.deployHookUrl,
  })
  return { moved, ...committed, warnings: [...warnings, ...committed.warnings] }
}

/** Deletes a document, preferring `git rm`, and commits the result. */
export async function removeContentFile(
  options: ContentGitOptions & { filePath: string; message: string },
): Promise<ContentGitResult & { removed: boolean }> {
  const gitRoot = findGitRoot(options.contentDir)
  const warnings: string[] = []
  let removed = false
  let removedByGit = false

  if (gitRoot) {
    const result = await git(gitRoot, [
      'rm',
      '--',
      toRepoPath(gitRoot, options.filePath),
    ])
    removed = result.ok
    removedByGit = result.ok
    if (!result.ok) warnings.push(`git rm failed: ${result.stderr}`)
  }

  if (!removed) {
    try {
      await unlink(options.filePath)
      removed = true
    } catch (error) {
      return {
        removed: false,
        ...emptyResult(),
        warnings: [
          ...warnings,
          `Could not delete the file: ${(error as Error).message}`,
        ],
      }
    }
  }

  // `git rm` already staged the deletion; only the filesystem fallback needs it.
  const committed = await commitContentPaths(gitRoot, {
    update: removedByGit ? [] : [options.filePath],
    check: [options.filePath],
    message: options.message,
    gitPush: options.gitPush,
    deployHookUrl: options.deployHookUrl,
  })
  return { removed, ...committed, warnings: [...warnings, ...committed.warnings] }
}

export interface ContentHistoryEntry {
  /** Short commit hash. */
  commit: string
  author: string
  /** ISO date of the commit. */
  date: string
  message: string
}

/**
 * Git history of one content file, newest first, or `null` when the content
 * directory is not in a repository.
 */
export async function contentFileHistory(options: {
  contentDir: string
  filePath: string
  limit?: number
}): Promise<ContentHistoryEntry[] | null> {
  const gitRoot = findGitRoot(options.contentDir)
  if (!gitRoot) return null
  const limit = Math.min(Math.max(options.limit ?? 30, 1), 100)
  const log = await git(gitRoot, [
    'log',
    `--max-count=${limit}`,
    '--follow',
    '--format=%h%x1f%an%x1f%aI%x1f%s',
    '--',
    toRepoPath(gitRoot, options.filePath),
  ])
  if (!log.ok) return null
  return log.stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [commit, author, date, message] = line.split('\x1F')
      return {
        commit: commit ?? '',
        author: author ?? '',
        date: date ?? '',
        message: message ?? '',
      }
    })
}

/** The file's content at one commit, or `null` when it cannot be read. */
export async function contentFileRevision(options: {
  contentDir: string
  filePath: string
  commit: string
}): Promise<string | null> {
  // The commit comes from the client; it must look like a hash, never a ref.
  if (!/^[0-9a-f]{4,40}$/i.test(options.commit)) return null
  const gitRoot = findGitRoot(options.contentDir)
  if (!gitRoot) return null
  const show = await git(gitRoot, [
    'show',
    `${options.commit}:${toRepoPath(gitRoot, options.filePath)}`,
  ])
  return show.ok ? show.stdout : null
}
