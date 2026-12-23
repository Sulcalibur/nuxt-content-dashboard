import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseComponentSource } from './runtime/app/utils/component-source'
import type {
  PaletteComponent,
  PaletteComponentOption,
} from './runtime/app/utils/palette'

/**
 * Walks `directory` recursively and returns relative `.vue` paths (using `/`).
 */
async function collectVueFiles(directory: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  entries.sort((a, b) => a.name.localeCompare(b.name))

  const results: string[] = []
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      results.push(...(await collectVueFiles(join(directory, entry.name), relative)))
    } else if (entry.isFile() && entry.name.endsWith('.vue')) {
      results.push(relative)
    }
  }
  return results
}

/**
 * The palette entries for every `.vue` file in the `components/content/`
 * directory (and subdirectories) of each source directory: the components
 * Nuxt Content makes available to Markdown.
 */
export async function discoverContentComponents(
  srcDirs: string[],
): Promise<PaletteComponent[]> {
  const components = new Map<string, PaletteComponent>()

  for (const srcDir of srcDirs) {
    const directory = join(srcDir, 'components', 'content')
    const files = await collectVueFiles(directory)
    for (const file of files) {
      const source = await readFile(join(directory, file), 'utf8').catch(() => '')
      if (!source) continue
      const parsed = parseComponentSource(file, source)
      components.set(parsed.name, { ...parsed, source: 'content' })
    }
  }

  return [...components.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** Option entries join the discovered ones and win on a name clash. */
export function mergePaletteComponents(
  discovered: PaletteComponent[],
  options: PaletteComponentOption[],
): PaletteComponent[] {
  const merged = new Map(discovered.map((entry) => [entry.name, entry]))

  for (const option of options ?? []) {
    if (!option?.name) continue
    merged.set(option.name, {
      name: option.name,
      label: option.label ?? option.name,
      description: option.description,
      props: Object.entries(option.props ?? {}).map(([name, type]) => ({
        name,
        type,
        required: false,
      })),
      slots: option.slots ?? [],
      hasDefaultSlot: Boolean(option.hasDefaultSlot),
      source: 'option',
    })
  }

  return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name))
}
