import { describe, expect, it } from 'vitest'
import { pageTypes as playgroundTypes } from '../playground/page-types'
import {
  defaultEditorLayout,
  fillTemplate,
  globToRegExp,
  humanizeKey,
  matchPageType,
  mergePageTypeOverride,
  normalizeDocumentPath,
  resolvePageTypes,
  serializePageTypeConfig,
  slugifyTitle,
  starterDocument,
  withoutEmpty,
  type PageTypeOptions,
  type TemplateValues,
} from '../src/runtime/app/utils/page-types'

const values: TemplateValues = {
  title: 'Hello world',
  slug: 'hello-world',
  today: '2026-12-16',
  type: 'blog-post',
}

describe('page type field labels', () => {
  it('humanises keys with dashes and underscores', () => {
    expect(humanizeKey('cover_image')).toBe('Cover image')
    expect(humanizeKey('post-type')).toBe('Post type')
    expect(humanizeKey('title')).toBe('Title')
  })

  it('slugifies a title', () => {
    expect(slugifyTitle('  Hello, World! ')).toBe('hello-world')
    expect(slugifyTitle('---')).toBe('')
  })
})

describe('page type matching', () => {
  it('keeps * inside one segment and lets ** cross them', () => {
    expect(globToRegExp('blog/**/*.md').test('blog/a.md')).toBe(true)
    expect(globToRegExp('blog/**/*.md').test('blog/2024/a.md')).toBe(true)
    expect(globToRegExp('blog/*.md').test('blog/2024/a.md')).toBe(false)
    expect(globToRegExp('blog/*.md').test('blog/a.txt')).toBe(false)
    expect(globToRegExp('blog/?.md').test('blog/a.md')).toBe(true)
    expect(globToRegExp('blog/?.md').test('blog/ab.md')).toBe(false)
  })

  it('normalises separators and leading slashes', () => {
    expect(normalizeDocumentPath('blog\\a.md')).toBe('blog/a.md')
    expect(globToRegExp('./blog/*.md').test('blog/a.md')).toBe(true)
  })

  it('takes the first matching type and falls back to null', () => {
    const types = resolvePageTypes({
      posts: { match: ['blog/**'] },
      everything: { match: ['**'] },
    })
    expect(matchPageType('blog/a.md', types)?.id).toBe('posts')
    expect(matchPageType('photos/a.md', types)?.id).toBe('everything')
    expect(matchPageType('blog/a.md', [])).toBeNull()
    expect(matchPageType('', types)).toBeNull()
  })
})

describe('resolving page types', () => {
  it('fills defaults', () => {
    const [type] = resolvePageTypes({
      'blog-post': {
        fields: { title: {}, draft: { type: 'toggle' } },
      },
    })
    expect(type).toMatchObject({
      id: 'blog-post',
      label: 'Blog post',
      icon: 'i-lucide-file-text',
      draftField: 'draft',
      match: [],
    })
    // Optional data is left out, never null (see "runtime config" below).
    expect(type).not.toHaveProperty('create')
    expect(type?.fields.title).toEqual({ key: 'title', type: 'text', label: 'Title', required: false })
    expect(type?.layout).toEqual([{ label: 'Fields', fields: ['title', 'draft'] }])
  })

  it('rejects an invalid id', () => {
    expect(() => resolvePageTypes({ '-bad': {} })).toThrow(/not a valid id/)
  })

  it('accepts color fields and rejects an unknown field type or select without options', () => {
    const [colored] = resolvePageTypes({
      page: { fields: { accent: { type: 'color', width: 'half' } } },
    })
    expect(colored?.fields.accent?.type).toBe('color')
    expect(() =>
      resolvePageTypes({
        page: { fields: { title: { type: 'colour' as never } } },
      }),
    ).toThrow(/unknown field type/)
    expect(() =>
      resolvePageTypes({ page: { fields: { category: { type: 'select' } } } }),
    ).toThrow(/needs options/)
  })

  it('normalises select options', () => {
    const [list] = resolvePageTypes({
      page: { fields: { category: { type: 'select', options: ['a', 'b'] } } },
    })
    expect(list?.fields.category?.options).toEqual([
      { label: 'a', value: 'a' },
      { label: 'b', value: 'b' },
    ])
    const [map] = resolvePageTypes({
      page: {
        fields: { category: { type: 'select', options: { a: 'First', b: 'Second' } } },
      },
    })
    expect(map?.fields.category?.options).toEqual([
      { label: 'First', value: 'a' },
      { label: 'Second', value: 'b' },
    ])
  })

  it('checks layout references and keeps unlisted fields', () => {
    const [type] = resolvePageTypes({
      page: {
        fields: { title: {}, date: {}, tags: {} },
        layout: [{ label: 'Main', fields: ['title'] }],
      },
    })
    expect(type?.layout).toEqual([
      { label: 'Main', fields: ['title'] },
      { label: 'Other fields', fields: ['date', 'tags'] },
    ])

    expect(() =>
      resolvePageTypes({
        page: { fields: { title: {} }, layout: [{ label: 'Main', fields: ['nope'] }] },
      }),
    ).toThrow(/not a field of this type/)

    expect(() =>
      resolvePageTypes({
        page: {
          fields: { title: {} },
          layout: [
            { label: 'One', fields: ['title'] },
            { label: 'Two', fields: ['title'] },
          ],
        },
      }),
    ).toThrow(/listed more than once/)
  })

  it('rejects create paths outside the content directory', () => {
    for (const path of ['/blog/a.md', '../a.md', 'blog/../a.md', 'blog//a.md']) {
      expect(() =>
        resolvePageTypes({ page: { create: { path } } }),
      ).toThrow(/relative file path/)
    }
  })

  it('derives match globs from the create path when match is omitted', () => {
    const [type] = resolvePageTypes({
      post: { create: { path: 'blog/{slug}.md' } },
    })
    expect(type?.match).toEqual(['blog/**'])
    const [root] = resolvePageTypes({ post: { create: { path: '{slug}.md' } } })
    expect(root?.match).toEqual(['**'])
  })

  it('hides the toggle with draftField: false', () => {
    const [type] = resolvePageTypes({ settings: { draftField: false } })
    expect(type).not.toHaveProperty('draftField')
    const [custom] = resolvePageTypes({ page: { draftField: 'unlisted' } })
    expect(custom?.draftField).toBe('unlisted')
  })

  it('rejects nested values in create frontmatter', () => {
    expect(() =>
      resolvePageTypes({
        page: { create: { path: 'a.md', frontmatter: { meta: { nested: true } as never } } },
      }),
    ).toThrow(/is not a string, number, boolean/)
    expect(() =>
      resolvePageTypes({
        page: { create: { path: 'a.md', frontmatter: { rows: [{ a: 1 }] as never } } },
      }),
    ).toThrow(/is not a string, number, boolean/)
  })
})

describe('runtime config transport', () => {
  it('withoutEmpty drops null and undefined at any depth and keeps empty values', () => {
    expect(
      withoutEmpty({
        a: null,
        b: undefined,
        c: false,
        d: 0,
        e: '',
        list: [{ gone: null, kept: 'x' }, null],
      }),
    ).toEqual({ c: false, d: 0, e: '', list: [{ kept: 'x' }, null] })
  })
  // Nuxt rewrites every `null` and `undefined` property of the runtime config
  // to `""` before it reaches the app (`provideFallbackValues` in
  // `@nuxt/schema`). Replayed here on the resolver's output.
  function nuxtNormalises(value: unknown): void {
    const object = value as Record<string, unknown>
    for (const key in object) {
      if (object[key] === undefined || object[key] === null) object[key] = ''
      else if (typeof object[key] === 'object') nuxtNormalises(object[key])
    }
  }

  const sample = () =>
    resolvePageTypes({
      post: {
        match: ['blog/**/*.md'],
        draftField: false,
        create: {
          path: 'blog/{slug}.md',
          frontmatter: { title: '{title}', draft: true },
          body: '# {title}',
        },
        fields: {
          title: { required: true, help: 'The headline' },
          category: { type: 'select', options: ['a'] },
          cover: { type: 'media' },
        },
        layout: [{ label: 'Main', fields: ['title'] }],
      },
      note: { label: 'Note', fields: { body: { type: 'textarea' } } },
      data: {
        create: {
          path: 'data/{slug}.json',
          content: '{ "title": "{title}" }',
          frontmatter: { ignored: true },
        },
      },
    })

  it('has no null or undefined anywhere', () => {
    const empties: string[] = []
    const visit = (value: unknown, at: string) => {
      if (value === null || value === undefined) empties.push(at)
      else if (typeof value === 'object') {
        for (const [key, item] of Object.entries(value)) visit(item, `${at}.${key}`)
      }
    }
    visit(sample(), 'types')
    expect(empties).toEqual([])
  })

  it('is unchanged by Nuxt’s normalisation and a JSON round trip', () => {
    // The replay reproduces the failure: a null does become an empty string.
    const broken = { create: null }
    nuxtNormalises(broken)
    expect(broken).toEqual({ create: '' })

    const types = JSON.parse(JSON.stringify(sample()))
    nuxtNormalises(types)
    expect(types).toEqual(sample())

    const [post, note, data] = types
    expect(post).not.toHaveProperty('draftField')
    expect(post.create).not.toHaveProperty('content')
    expect(note).not.toHaveProperty('create')
    expect(data?.create).toHaveProperty('content')
  })

  it('resolves the same from options that Nuxt has already normalised', () => {
    // Module options go through the same rewrite before `setup` sees them.
    const config: Record<string, PageTypeOptions> = {
      post: {
        match: ['blog/**/*.md'],
        draftField: false,
        create: { path: 'blog/{slug}.md', frontmatter: { title: '{title}', tags: [] } },
        fields: {
          title: { required: true, help: null as never },
          cover: { type: 'media' as const },
        },
        layout: [{ label: 'Main', fields: ['title'] }],
      },
      page: { fields: { body: { type: 'textarea' as const } } },
    }
    const normalised = JSON.parse(JSON.stringify(config))
    nuxtNormalises(normalised)

    expect(resolvePageTypes(normalised)).toEqual(resolvePageTypes(config))
  })
})

describe('starter documents', () => {
  it('fills templates and writes frontmatter for Markdown', () => {
    const [type] = resolvePageTypes({
      post: {
        create: {
          path: 'blog/{slug}.md',
          frontmatter: { title: '{title}', date: '{today}', draft: true },
          body: '# {title}\n',
        },
      },
    })
    if (!type) throw new Error('type missing')
    expect(starterDocument(type, values)).toEqual({
      path: 'blog/hello-world.md',
      content: '---\ntitle: Hello world\ndate: 2026-12-16\ndraft: true\n---\n# Hello world\n',
    })
  })

  it('quotes frontmatter values that YAML needs quoted', () => {
    const [type] = resolvePageTypes({
      post: {
        create: {
          path: 'blog/{slug}.md',
          frontmatter: { title: 'A: B' },
        },
      },
    })
    if (!type) throw new Error('type missing')
    expect(starterDocument(type, values)?.content).toBe('---\ntitle: "A: B"\n---\n')
  })

  it('writes JSON and YAML data files from frontmatter', () => {
    const [json] = resolvePageTypes({
      data: { create: { path: 'landing/{slug}.json', frontmatter: { title: '{title}' } } },
    })
    if (!json) throw new Error('type missing')
    expect(starterDocument(json, values)?.content).toBe('{\n  "title": "Hello world"\n}\n')

    const [yaml] = resolvePageTypes({
      data: { create: { path: 'landing/{slug}.yml', frontmatter: { title: '{title}' } } },
    })
    if (!yaml) throw new Error('type missing')
    expect(starterDocument(yaml, values)?.content).toBe('title: Hello world\n')
  })

  it('lets a full content template replace frontmatter and body', () => {
    const [type] = resolvePageTypes({
      data: {
        create: {
          path: 'landing/{slug}.json',
          content: '{\n  "name": "{title}"\n}\n',
          frontmatter: { ignored: true },
        },
      },
    })
    if (!type) throw new Error('type missing')
    expect(starterDocument(type, values)?.content).toBe('{\n  "name": "Hello world"\n}\n')
  })

  it('returns null without a create template', () => {
    const [type] = resolvePageTypes({ page: {} })
    if (!type) throw new Error('type missing')
    expect(starterDocument(type, values)).toBeNull()
  })

  it('writes lists in the create frontmatter, with their variables filled', () => {
    const [type] = resolvePageTypes({
      post: {
        create: {
          path: 'blog/{slug}.md',
          frontmatter: { categories: ['{type}'], tags: [], draft: true, count: 3 },
        },
      },
    })
    if (!type) throw new Error('type missing')
    expect(starterDocument(type, values)?.content).toBe(
      '---\ncategories:\n  - blog-post\ntags: []\ndraft: true\ncount: 3\n---\n',
    )
  })

  it('fills placeholders and leaves unknown ones alone', () => {
    expect(fillTemplate('{type}/{slug}-{unknown}', values)).toBe('blog-post/hello-world-{unknown}')
  })
})

describe('the playground’s page types', () => {
  // The demo's configuration is the documented example, so it has to resolve.
  // Its options are normalised the way Nuxt does before the module sees them.
  const types = (() => {
    const normalised = JSON.parse(JSON.stringify(playgroundTypes))
    for (const object of Object.values(normalised) as Record<string, unknown>[]) {
      for (const key in object) {
        if (object[key] === undefined || object[key] === null) object[key] = ''
      }
    }
    return resolvePageTypes(normalised)
  })()

  it('resolve into six types', () => {
    expect(types.map((type) => type.id)).toEqual([
      'blog-post',
      'photo',
      'micro-post',
      'category',
      'site-settings',
      'landing',
    ])
    expect(types.map((type) => type.label)).toEqual([
      'Blog post',
      'Photo',
      'Micro post',
      'Category',
      'Site settings',
      'Landing',
    ])
  })

  it('match the demo’s documents by folder', () => {
    expect(matchPageType('blog/leaving-london.md', types)?.id).toBe('blog-post')
    expect(matchPageType('photos/test-photo.md', types)?.id).toBe('photo')
    expect(matchPageType('micro-posts/2026-07-06-worldcup.md', types)?.id).toBe('micro-post')
    expect(matchPageType('categories/design.json', types)?.id).toBe('category')
    const settings = matchPageType('landing/site-settings.json', types)
    expect(settings?.id).toBe('site-settings')
    expect(settings?.sidebar).toBe('overview')
    expect(matchPageType('landing/home.json', types)?.id).toBe('landing')
    expect(matchPageType('unmatched/about.md', types)).toBeNull()
  })

  it('pick tailored default editor layouts', () => {
    expect(defaultEditorLayout('blog/leaving-london.md', matchPageType('blog/leaving-london.md', types))).toBe('editorial')
    expect(defaultEditorLayout('photos/test-photo.md', matchPageType('photos/test-photo.md', types))).toBe('media')
    expect(defaultEditorLayout('categories/design.json', matchPageType('categories/design.json', types))).toBe('form')
    expect(defaultEditorLayout('landing/home.json', matchPageType('landing/home.json', types))).toBe('form')
    expect(defaultEditorLayout('data/raw.json', null)).toBe('form')
    expect(defaultEditorLayout('notes/plain.md', null)).toBe('editorial')
  })

  it('serializes a resolved page type back into clean config JSON', () => {
    const post = matchPageType('blog/leaving-london.md', types)
    if (!post) throw new Error('post type missing')
    const serialized = JSON.parse(serializePageTypeConfig(post)) as Record<string, PageTypeOptions>
    expect(serialized['blog-post']?.editorLayout).toBe('editorial')
    expect(serialized['blog-post']?.fields?.title?.required).toBe(true)
    expect(serialized['blog-post']?.layout).toHaveLength(3)
  })

  it('offer a create template for three of them', () => {
    expect(types.filter((type) => type.create).map((type) => type.id)).toEqual([
      'blog-post',
      'photo',
      'category',
    ])
    const [post, photo, , category] = types
    if (!post?.create || !photo?.create || !category?.create) throw new Error('create missing')
    expect(starterDocument(post, values)?.path).toBe('blog/hello-world.md')
    expect(starterDocument(photo, values)?.path).toBe('photos/hello-world.md')
    const starter = starterDocument(category, values)
    expect(starter?.path).toBe('categories/hello-world.json')
    expect(JSON.parse(starter?.content ?? '')).toEqual({
      name: 'Hello world',
      slug: 'hello-world',
      description: '',
      color: '#64748b',
    })
  })

  it('merges newly added base fields into a saved Layout Studio override', () => {
    const [base] = resolvePageTypes({
      post: {
        fields: {
          title: { required: true },
          postType: { type: 'select', options: ['normal', 'featured'] },
          bgColor: { type: 'color' },
        },
        layout: [
          { label: 'Post', fields: ['title'] },
          { label: 'Appearance', fields: ['postType', 'bgColor'] },
        ],
      },
    })
    const [staleOverride] = resolvePageTypes({
      post: {
        editorLayout: 'form',
        fields: { title: { label: 'Headline', required: true } },
        layout: [{ label: 'Post', fields: ['title'] }],
      },
    })
    if (!base || !staleOverride) throw new Error('types missing')
    const merged = mergePageTypeOverride(base, staleOverride)
    expect(merged.editorLayout).toBe('form')
    expect(merged.fields.title?.label).toBe('Headline')
    expect(merged.fields.postType?.type).toBe('select')
    expect(merged.fields.bgColor?.type).toBe('color')
    expect(merged.layout).toEqual([
      { label: 'Post', fields: ['title'] },
      { label: 'Appearance', fields: ['postType', 'bgColor'] },
    ])
  })
})
