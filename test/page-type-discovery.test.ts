import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  discoverLayouts,
  discoverPageTypes,
  mergeDiscoveredPageTypes,
} from '../src/page-type-discovery'

const tempDirs: string[] = []

async function createTempApp() {
  const root = await mkdtemp(join(tmpdir(), 'ncd-discovery-'))
  tempDirs.push(root)
  const srcDir = join(root, 'app')
  const contentDir = join(root, 'content')
  await mkdir(srcDir, { recursive: true })
  await mkdir(contentDir, { recursive: true })
  return { root, srcDir, contentDir }
}

afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('discoverLayouts', () => {
  it('returns default first and kebab-cases layout filenames while skipping partials and non-vue files', async () => {
    const { root, srcDir } = await createTempApp()
    const layerSrcDir = join(root, 'layer')
    await mkdir(join(srcDir, 'layouts'), { recursive: true })
    await mkdir(join(layerSrcDir, 'layouts'), { recursive: true })

    await writeFile(join(srcDir, 'layouts', 'BlogPost.vue'), '<template><slot /></template>')
    await writeFile(join(srcDir, 'layouts', 'default.vue'), '<template><slot /></template>')
    await writeFile(join(srcDir, 'layouts', '_partial.vue'), '<template><slot /></template>')
    await writeFile(join(srcDir, 'layouts', 'readme.txt'), 'ignore me')
    await writeFile(join(layerSrcDir, 'layouts', 'Editorial.vue'), '<template><slot /></template>')
    await writeFile(join(layerSrcDir, 'layouts', 'default.vue'), '<template><slot /></template>')

    const layouts = await discoverLayouts([srcDir, layerSrcDir])
    expect(layouts).toEqual(['default', 'blog-post', 'editorial'])
  })

  it('returns an empty list when layouts directories do not exist', async () => {
    const { srcDir } = await createTempApp()
    await expect(discoverLayouts([srcDir])).resolves.toEqual([])
  })
})

describe('discoverPageTypes', () => {
  it('discovers dynamic Markdown sections and adds a layout field when multiple layouts exist', async () => {
    const { srcDir, contentDir } = await createTempApp()
    await mkdir(join(srcDir, 'pages', 'projects'), { recursive: true })
    await writeFile(join(srcDir, 'pages', 'projects', '[...slug].vue'), '<template><div /></template>')

    await mkdir(join(srcDir, 'pages', 'about'), { recursive: true })
    await writeFile(join(srcDir, 'pages', 'about', 'index.vue'), '<template><div /></template>')

    await mkdir(join(srcDir, 'pages', 'admin'), { recursive: true })
    await writeFile(join(srcDir, 'pages', 'admin', '[slug].vue'), '<template><div /></template>')

    await mkdir(join(srcDir, 'pages', 'api'), { recursive: true })
    await writeFile(join(srcDir, 'pages', 'api', '[slug].vue'), '<template><div /></template>')

    await mkdir(join(srcDir, 'pages', '_drafts'), { recursive: true })
    await writeFile(join(srcDir, 'pages', '_drafts', '[slug].vue'), '<template><div /></template>')

    const types = await discoverPageTypes([srcDir], contentDir, ['default', 'wide'])

    expect(Object.keys(types)).toEqual(['projects'])
    expect(types.projects).toMatchObject({
      label: 'Projects',
      icon: 'i-lucide-file-text',
      match: ['projects/**/*.md'],
      editorLayout: 'editorial',
      create: {
        path: 'projects/{slug}.md',
        frontmatter: {
          title: '{title}',
          date: '{today}',
          draft: true,
        },
        body: '# {title}\n',
      },
    })
    expect(types.projects?.fields?.layout).toEqual({
      label: 'Layout',
      type: 'select',
      options: ['default', 'wide'],
    })
  })

  it('discovers JSON sections when the matching content directory holds only JSON files', async () => {
    const { srcDir, contentDir } = await createTempApp()
    await mkdir(join(srcDir, 'pages', 'authors'), { recursive: true })
    await writeFile(join(srcDir, 'pages', 'authors', '[slug].vue'), '<template><div /></template>')
    await mkdir(join(contentDir, 'authors'), { recursive: true })
    await writeFile(join(contentDir, 'authors', 'ada.json'), '{"name": "Ada"}')

    const types = await discoverPageTypes([srcDir], contentDir, ['default'])

    expect(types.authors).toEqual({
      label: 'Authors',
      icon: 'i-lucide-braces',
      match: ['authors/*.json'],
      editorLayout: 'form',
      draftField: false,
      create: {
        path: 'authors/{slug}.json',
        content: '{\n  "title": "{title}",\n  "slug": "{slug}"\n}\n',
      },
      fields: {
        title: { required: true },
        slug: {},
        description: { type: 'textarea' },
      },
    })
  })
})

describe('mergeDiscoveredPageTypes', () => {
  it('keeps explicit types first and skips discovered types covered by configured id or glob', () => {
    const discovered = {
      blog: {
        label: 'Blog',
        match: ['blog/**/*.md'],
        create: { path: 'blog/{slug}.md' },
      },
      landing: {
        label: 'Landing',
        match: ['landing/*.json'],
        create: { path: 'landing/{slug}.json', content: '{}\n' },
      },
      notes: {
        label: 'Notes',
        match: ['notes/**/*.md'],
        create: { path: 'notes/{slug}.md' },
      },
    }

    const configured = {
      'blog-post': {
        label: 'Blog post',
        match: ['blog/**/*.md'],
        create: { path: 'blog/{slug}.md' },
      },
      'site-settings': {
        label: 'Site settings',
        match: ['landing/site-settings.json'],
      },
    }

    const merged = mergeDiscoveredPageTypes(discovered, configured)
    expect(Object.keys(merged)).toEqual(['blog-post', 'site-settings', 'landing', 'notes'])
    expect(merged['blog-post']?.label).toBe('Blog post')
    expect(merged.landing?.label).toBe('Landing')
  })
})
