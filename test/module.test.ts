import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addComponent,
  addComponentsDir,
  addImportsDir,
  addLayout,
  addServerHandler,
  addTemplate,
  extendPages,
  hasNuxtModule,
} from '@nuxt/kit'
import module, { resolveMediaOptions, type ModuleOptions } from '../src/module'

// The module reads the host's stylesheets to see whether one imports
// Tailwind. Serve them from a map so each test chooses what the host has.
let hostFiles: Record<string, string> = {}
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    readFile: vi.fn((path: string, ...rest: unknown[]) =>
      path in hostFiles
        ? Promise.resolve(hostFiles[path])
        : (actual.readFile as (...a: unknown[]) => unknown)(path, ...rest),
    ),
  }
})

// The module only needs Nuxt's context for registration helpers, so replace
// those with spies: the tests then check what would be registered without
// having to fake a whole Nuxt instance.
vi.mock('@nuxt/kit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nuxt/kit')>()
  return {
    ...actual,
    addComponent: vi.fn(),
    addComponentsDir: vi.fn(),
    addImportsDir: vi.fn(),
    addLayout: vi.fn(),
    addServerHandler: vi.fn(),
    addTemplate: vi.fn((template: { filename: string }) => ({
      dst: `#build/${template.filename}`,
    })),
    extendPages: vi.fn(),
    hasNuxtModule: vi.fn(() => true),
    resolvePath: vi.fn(async (path: string) => path),
  }
})

const defaults: ModuleOptions = {
  adminPath: '/admin',
  contentDir: 'content',
  gitPush: true,
  media: { destinations: [], maxSize: 10 * 1024 * 1024, svg: 'block' },
  preview: { wrapperClass: 'prose' },
  components: [],
  types: {},
}

// `getMeta`/`getOptions` are optional on the NuxtModule type but always
// present on a module created with defineNuxtModule.
const getMeta = module.getMeta as NonNullable<typeof module.getMeta>
const getOptions = module.getOptions as NonNullable<typeof module.getOptions>

// A minimal stand-in for the Nuxt instance: the module only reads/writes
// `nuxt.options` and registers hooks, so a full Nuxt context is not needed.
function createNuxt() {
  return {
    hook: vi.fn(),
    options: {
      rootDir: '/virtual/app',
      runtimeConfig: { public: {} },
      css: [],
    },
  } as unknown as NonNullable<Parameters<typeof module>[1]>
}

function runModule(
  options: Partial<ModuleOptions>,
  nuxt: ReturnType<typeof createNuxt>,
) {
  return module({ ...defaults, ...options }, nuxt)
}

beforeEach(() => {
  vi.clearAllMocks()
  hostFiles = {}
  // clearAllMocks keeps implementations, so restore the default the
  // "without @nuxt/content" test turns off.
  vi.mocked(hasNuxtModule).mockReturnValue(true)
})

describe('nuxt-content-dashboard module', () => {
  it('declares its meta', async () => {
    await expect(getMeta()).resolves.toMatchObject({
      name: 'nuxt-content-dashboard',
      configKey: 'contentDashboard',
    })
  })

  it('exposes the documented defaults', async () => {
    const options = await getOptions({}, createNuxt())

    expect(options).toMatchObject(defaults)
    expect(options.password).toBeUndefined()
    expect(options.sessionSecret).toBeUndefined()
    expect(options.deployHookUrl).toBeUndefined()
  })

  it('merges user options over the defaults', async () => {
    const options = await getOptions(
      { adminPath: '/cms', gitPush: false },
      createNuxt(),
    )

    expect(options.adminPath).toBe('/cms')
    expect(options.gitPush).toBe(false)
    expect(options.contentDir).toBe('content')
  })

  it('puts adminPath, the preview settings and the content flag in public runtime config, the rest in private', async () => {
    const nuxt = createNuxt()

    await runModule({ adminPath: '/cms' }, nuxt)

    expect(nuxt.options.runtimeConfig.public.contentDashboard).toEqual({
      adminPath: '/cms',
      content: true,
      gitPush: true,
      preview: { wrapperClass: 'prose' },
      palette: [],
      layouts: [],
      types: [],
    })
    expect(nuxt.options.runtimeConfig.contentDashboard).toMatchObject({
      adminPath: '/cms',
      contentDir: '/virtual/app/content',
      gitPush: true,
      media: {
        maxSize: 10 * 1024 * 1024,
        destinations: [
          {
            id: 'uploads',
            label: 'Uploads',
            driver: 'local',
            dir: '/virtual/app/public/uploads',
            publicPath: '/uploads',
            git: true,
          },
        ],
      },
    })
  })

  it('resolves contentDir from the Nuxt root directory', async () => {
    const nuxt = createNuxt()

    await runModule({ contentDir: 'docs' }, nuxt)

    expect(nuxt.options.runtimeConfig.contentDashboard).toMatchObject({
      contentDir: '/virtual/app/docs',
    })
  })

  it('falls back to NUXT_CONTENT_DASHBOARD_* env vars', async () => {
    vi.stubEnv('NUXT_CONTENT_DASHBOARD_PASSWORD', 'env-password')
    vi.stubEnv('NUXT_CONTENT_DASHBOARD_SESSION_SECRET', 'env-secret')
    vi.stubEnv('NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK', 'https://deploy.test/hook')

    try {
      const nuxt = createNuxt()

      await runModule({}, nuxt)

      expect(nuxt.options.runtimeConfig.contentDashboard).toMatchObject({
        password: 'env-password',
        sessionSecret: 'env-secret',
        deployHookUrl: 'https://deploy.test/hook',
      })
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('registers the admin pages under adminPath', async () => {
    await runModule({ adminPath: '/cms' }, createNuxt())

    const callback = vi.mocked(extendPages).mock.calls[0]?.[0]
    expect(callback).toBeTypeOf('function')

    const pages: Array<{ name?: string; path: string; file: string }> = []
    callback?.(pages as never)

    expect(pages.map((page) => page.path)).toEqual(['/cms', '/cms/login'])
    expect(pages.map((page) => page.name)).toEqual([
      'content-dashboard',
      'content-dashboard-login',
    ])
    expect(pages.every((page) => page.file.endsWith('.vue'))).toBe(true)
  })

  it('registers the components and composables, with no host layout', async () => {
    await runModule({}, createNuxt())

    // The dashboard owns its full surface (AdminShell wraps UApp), so it must
    // not register a layout that could clash with the host app's own.
    expect(addLayout).not.toHaveBeenCalled()
    expect(addComponentsDir).toHaveBeenCalledWith(
      expect.objectContaining({
        path: expect.stringMatching(/components$/),
        pathPrefix: false,
      }),
    )
    expect(addImportsDir).toHaveBeenCalledWith(
      expect.stringMatching(/composables$/),
    )
  })

  it('adds its Tailwind source plugin to the Vite config', async () => {
    const nuxt = createNuxt()

    await runModule({}, nuxt)

    const [name, callback] = vi.mocked(nuxt.hook).mock.calls.find(
      ([hook]) => hook === 'vite:extendConfig',
    ) ?? [undefined, undefined]
    expect(name).toBe('vite:extendConfig')

    const config = { plugins: [{ name: 'host-plugin' }] }
    ;(callback as unknown as (value: typeof config) => void)(config)
    // First, so it runs before Tailwind's own `pre` plugin.
    expect(config.plugins.map((plugin) => plugin.name)).toEqual([
      'nuxt-content-dashboard:tailwind-source',
      'host-plugin',
    ])
  })

  it('registers the MDC preview by name when the host has @nuxt/content', async () => {
    await runModule({}, createNuxt())

    expect(addComponent).toHaveBeenCalledWith({
      name: 'AdminPreviewMdc',
      filePath: expect.stringMatching(/app\/mdc\/AdminPreviewMdc\.vue$/),
    })
  })

  it('registers the plain Markdown preview under the same name without @nuxt/content', async () => {
    vi.mocked(hasNuxtModule).mockReturnValue(false)
    const nuxt = createNuxt()

    await runModule({}, nuxt)

    expect(addComponent).toHaveBeenCalledWith({
      name: 'AdminPreviewMdc',
      filePath: expect.stringMatching(/components\/AdminPreviewBasic\.vue$/),
    })
    expect(
      vi.mocked(addServerHandler).mock.calls.map(([handler]) => handler.route),
    ).not.toContain('/api/content-dashboard/schema')
    expect(nuxt.options.runtimeConfig.public.contentDashboard).toMatchObject({
      content: false,
    })
  })

  it('passes the preview wrapper class through', async () => {
    const nuxt = createNuxt()

    await runModule({ preview: { wrapperClass: 'entry-content' } }, nuxt)

    expect(nuxt.options.runtimeConfig.public.contentDashboard).toMatchObject({
      preview: { wrapperClass: 'entry-content' },
    })
  })

  it('puts the configured palette entries in public runtime config', async () => {
    const nuxt = createNuxt()

    await runModule(
      { components: [{ name: 'u-button', props: { to: 'string' } }] },
      nuxt,
    )

    expect(nuxt.options.runtimeConfig.public.contentDashboard).toMatchObject({
      palette: [
        {
          name: 'u-button',
          label: 'u-button',
          props: [{ name: 'to', type: 'string', required: false }],
          slots: [],
          source: 'option',
        },
      ],
    })
  })

  it('puts resolved page types in public runtime config', async () => {
    const nuxt = createNuxt()

    await runModule(
      {
        types: {
          post: {
            match: ['blog/**/*.md'],
            create: {
              path: 'blog/{slug}.md',
              frontmatter: { title: '{title}' },
            },
            fields: {
              title: { required: true },
              cover: { type: 'media' },
            },
            layout: [{ label: 'Main', fields: ['title'] }],
          },
        },
      },
      nuxt,
    )

    expect(nuxt.options.runtimeConfig.public.contentDashboard).toMatchObject({
      types: [
        {
          id: 'post',
          label: 'Post',
          match: ['blog/**/*.md'],
          draftField: 'draft',
          fields: {
            title: { type: 'text', required: true },
            cover: { type: 'media' },
          },
          layout: [
            { label: 'Main', fields: ['title'] },
            { label: 'Other fields', fields: ['cover'] },
          ],
        },
      ],
    })
  })

  it('rejects a media field pointing at an unknown destination', async () => {
    await expect(
      runModule(
        {
          types: {
            post: { fields: { cover: { type: 'media', destination: 'nope' } } },
          },
        },
        createNuxt(),
      ),
    ).rejects.toThrow(/media destination "nope"/)
  })

  it('registers every API handler', async () => {
    await runModule({}, createNuxt())

    const routes = vi
      .mocked(addServerHandler)
      .mock.calls.map(([handler]) => `${handler.method} ${handler.route}`)

    expect(routes).toEqual([
      'post /api/content-dashboard/login',
      'post /api/content-dashboard/logout',
      'get /api/content-dashboard/session',
      'get /api/content-dashboard/search',
      'post /api/content-dashboard/check',
      'get /api/content-dashboard/media',
      'post /api/content-dashboard/media',
      'delete /api/content-dashboard/media',
      'get /api/content-dashboard/media/settings',
      'put /api/content-dashboard/media/settings',
      'post /api/content-dashboard/media/test',
      'post /api/content-dashboard/media/directories',
      'patch /api/content-dashboard/media/directories',
      'delete /api/content-dashboard/media/directories',
      'post /api/content-dashboard/media/move',
      'get /api/content-dashboard/media/references',
      'get /api/content-dashboard/documents',
      'post /api/content-dashboard/documents',
      'get /api/content-dashboard/documents/**:path',
      'put /api/content-dashboard/documents/**:path',
      'delete /api/content-dashboard/documents/**:path',
      'post /api/content-dashboard/documents/**:path',
      'get /api/content-dashboard/schema',
    ])
  })

  it('adds a Tailwind and Nuxt UI stylesheet when the host has none', async () => {
    const nuxt = createNuxt()
    await runModule({}, nuxt)

    expect(nuxt.options.css).toContain(
      '#build/nuxt-content-dashboard-tailwind.css',
    )
    expect(addTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        filename: 'nuxt-content-dashboard-tailwind.css',
      }),
    )
  })

  it('leaves the host stylesheet alone when it already imports Tailwind', async () => {
    const nuxt = createNuxt()
    nuxt.options.css = ['~/assets/main.css']
    hostFiles['~/assets/main.css'] = "@import 'tailwindcss';\n@import '@nuxt/ui';\n"
    await runModule({}, nuxt)

    expect(nuxt.options.css).not.toContain(
      '#build/nuxt-content-dashboard-tailwind.css',
    )
  })

  it('adds the dashboard stylesheet (surface, color-scheme, DevTools)', async () => {
    const nuxt = createNuxt()
    await runModule({}, nuxt)

    expect(nuxt.options.css).toContain('#build/nuxt-content-dashboard.css')
    expect(addTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ filename: 'nuxt-content-dashboard.css' }),
    )
  })
})

describe('resolveMediaOptions', () => {
  const root = '/virtual/app'

  it('defaults to public/uploads, committed to Git', () => {
    const expected = {
      maxSize: 10 * 1024 * 1024,
      svg: 'block',
      destinations: [
        {
          id: 'uploads',
          label: 'Uploads',
          driver: 'local',
          dir: '/virtual/app/public/uploads',
          publicPath: '/uploads',
          git: true,
        },
      ],
    }
    expect(resolveMediaOptions(undefined, root)).toEqual(expected)
    expect(resolveMediaOptions({ destinations: [] }, root)).toEqual(expected)
  })

  it('derives the public path of a folder inside public/', () => {
    const { destinations } = resolveMediaOptions(
      {
        destinations: [
          { id: 'root', label: 'Root', driver: 'local', dir: 'public' },
          {
            id: 'img',
            label: 'Images',
            driver: 'local',
            dir: 'public/images',
            git: false,
          },
        ],
      },
      root,
    )
    expect(destinations[0]).toMatchObject({
      dir: '/virtual/app/public',
      publicPath: '/',
      git: true,
    })
    expect(destinations[1]).toMatchObject({
      dir: '/virtual/app/public/images',
      publicPath: '/images',
      git: false,
    })
  })

  it('uses an explicit public path for a folder outside public/', () => {
    const { destinations } = resolveMediaOptions(
      {
        destinations: [
          {
            id: 'assets',
            label: 'Assets',
            driver: 'local',
            dir: 'assets/img',
            publicPath: 'media/',
          },
        ],
      },
      root,
    )
    expect(destinations[0]).toMatchObject({
      dir: '/virtual/app/assets/img',
      publicPath: '/media',
    })
  })

  it('refuses a folder outside public/ with no public path', () => {
    expect(() =>
      resolveMediaOptions(
        {
          destinations: [
            { id: 'assets', label: 'Assets', driver: 'local', dir: 'assets' },
          ],
        },
        root,
      ),
    ).toThrow(/outside/)
  })

  it('fills in an S3 destination', () => {
    const { destinations } = resolveMediaOptions(
      {
        destinations: [
          {
            id: 'r2',
            label: 'R2',
            driver: 's3',
            bucket: ' site-media ',
            prefix: '/images/',
            endpoint: 'https://account.r2.cloudflarestorage.com/',
            publicUrl: 'https://media.example.com/',
          },
        ],
      },
      root,
    )
    expect(destinations[0]).toEqual({
      id: 'r2',
      label: 'R2',
      driver: 's3',
      bucket: 'site-media',
      prefix: 'images',
      endpoint: 'https://account.r2.cloudflarestorage.com',
      region: 'auto',
      publicUrl: 'https://media.example.com',
      forcePathStyle: undefined,
      accessKeyId: undefined,
      secretAccessKey: undefined,
    })
  })

  it('requires a region for Amazon S3, which has no endpoint', () => {
    const destination = {
      id: 'aws',
      label: 'AWS',
      driver: 's3' as const,
      bucket: 'b',
      publicUrl: 'https://b.s3.eu-west-1.amazonaws.com',
    }
    expect(() =>
      resolveMediaOptions({ destinations: [destination] }, root),
    ).toThrow(/region/)
    expect(
      resolveMediaOptions(
        { destinations: [{ ...destination, region: 'eu-west-1' }] },
        root,
      ).destinations[0],
    ).toMatchObject({ endpoint: null, region: 'eu-west-1' })
  })

  it.each([
    [
      'a missing bucket',
      { id: 'r2', label: 'R2', driver: 's3', publicUrl: 'https://m.example.com' },
      /bucket/,
    ],
    [
      'a missing public URL',
      { id: 'r2', label: 'R2', driver: 's3', bucket: 'b' },
      /publicUrl/,
    ],
    ['an unknown driver', { id: 'x', label: 'X', driver: 'ftp' }, /driver/],
    [
      'an invalid id',
      { id: 'has space', label: 'X', driver: 'local', dir: 'public/x' },
      /not a valid id/,
    ],
  ])('rejects %s', (_label, destination, message) => {
    expect(() =>
      resolveMediaOptions({ destinations: [destination as never] }, root),
    ).toThrow(message)
  })

  it('rejects duplicate ids', () => {
    expect(() =>
      resolveMediaOptions(
        {
          destinations: [
            { id: 'a', label: 'A', driver: 'local', dir: 'public/a' },
            { id: 'a', label: 'B', driver: 'local', dir: 'public/b' },
          ],
        },
        root,
      ),
    ).toThrow(/more than one/)
  })

  it('rejects a max size that is not a whole number of bytes', () => {
    expect(() => resolveMediaOptions({ maxSize: 0 }, root)).toThrow(/maxSize/)
    expect(() => resolveMediaOptions({ maxSize: 1.5 }, root)).toThrow(/maxSize/)
  })

  it('blocks SVG uploads unless they are allowed', () => {
    expect(resolveMediaOptions({}, root).svg).toBe('block')
    expect(resolveMediaOptions({ svg: 'allow' }, root).svg).toBe('allow')
  })
})
