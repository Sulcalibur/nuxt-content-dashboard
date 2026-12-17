import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'

/** Every visible file under `directory`, as absolute paths. */
async function walkFiles(directory: string, out: string[]): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    () => [],
  )
  for (const entry of entries) {
    // Hidden files and directories (.git, .data, editor leftovers) are skipped.
    if (entry.name.startsWith('.')) continue
    const entryPath = join(directory, entry.name)
    if (entry.isDirectory()) {
      await walkFiles(entryPath, out)
    } else if (entry.isFile()) {
      out.push(entryPath)
    }
  }
}

async function walkDirectories(directory: string, out: string[]): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    () => [],
  )
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (!entry.isDirectory()) continue
    const entryPath = join(directory, entry.name)
    out.push(entryPath)
    await walkDirectories(entryPath, out)
  }
}

/** Every visible file under `directory`; a missing directory lists nothing. */
export async function contentFiles(directory: string): Promise<string[]> {
  const files: string[] = []
  await walkFiles(resolve(directory), files)
  return files
}

/** Every visible subdirectory under `directory`; a missing directory lists nothing. */
export async function contentDirectories(directory: string): Promise<string[]> {
  const directories: string[] = []
  await walkDirectories(resolve(directory), directories)
  return directories
}
