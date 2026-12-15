import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addComponentsDir,
  addImportsDir,
  addLayout,
  addServerHandler,
  extendPages,
} from '@nuxt/kit'
import module, { type ModuleOptions } from '../src/module'

// The module only needs Nuxt's context for registration helpers, so replace
// those with spies: the tests then check what would be registered without
// having to fake a whole Nuxt instance.
vi.mock('@nuxt/kit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nuxt/kit')>()
  return {
    ...actual,
    addComponentsDir: vi.fn(),
    addImportsDir: vi.fn(),
    addLayout: vi.fn(),
    addServerHandler: vi.fn(),
    extendPages: vi.fn(),
    hasNuxtModule: vi.fn(() => true),
  }
})

const defaults: ModuleOptions = {
  adminPath: '/admin',
  contentDir: 'content',
  gitPush: true,
}

// `getMeta`/`getOptions` are optional on the NuxtModule type but always
// present on a module created with defineNuxtModule.
const getMeta = module.getMeta as NonNullable<typeof module.getMeta>
const getOptions = module.getOptions as NonNullable<typeof module.getOptions>

// A minimal stand-in for the Nuxt instance: the module only reads/writes
// `nuxt.options`, so a full Nuxt context is not needed.
function createNuxt() {
  return {
    options: {
      rootDir: '/virtual/app',
      runtimeConfig: { public: {} },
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

  it('puts adminPath in public runtime config and the rest in private', async () => {
    const nuxt = createNuxt()

    await runModule({ adminPath: '/cms' }, nuxt)

    expect(nuxt.options.runtimeConfig.public.contentDashboard).toEqual({
      adminPath: '/cms',
    })
    expect(nuxt.options.runtimeConfig.contentDashboard).toMatchObject({
      adminPath: '/cms',
      contentDir: '/virtual/app/content',
      gitPush: true,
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
      'get /api/content-dashboard/media',
      'post /api/content-dashboard/media',
      'delete /api/content-dashboard/media',
      'get /api/content-dashboard/documents',
      'post /api/content-dashboard/documents',
      'get /api/content-dashboard/documents/**:path',
      'put /api/content-dashboard/documents/**:path',
      'delete /api/content-dashboard/documents/**:path',
      'post /api/content-dashboard/documents/**:path',
      'get /api/content-dashboard/schema',
    ])
  })
})
