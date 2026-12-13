import { describe, expect, it, vi } from 'vitest'
import module, { type ModuleOptions } from '../src/module'

const defaults: ModuleOptions = {
  adminPath: '/admin',
  uploadsDir: 'public/uploads',
  maxUploadSize: 10 * 1024 * 1024,
}

// `getMeta`/`getOptions` are optional on the NuxtModule type but always
// present on a module created with defineNuxtModule.
const getMeta = module.getMeta as NonNullable<typeof module.getMeta>
const getOptions = module.getOptions as NonNullable<typeof module.getOptions>

// A minimal stand-in for the Nuxt instance: the module only reads/writes
// `nuxt.options`, so a full Nuxt context is not needed.
function createNuxt() {
  return {
    options: { runtimeConfig: { public: {} } },
  } as unknown as NonNullable<Parameters<typeof module>[1]>
}

function runModule(
  options: Partial<ModuleOptions>,
  nuxt: ReturnType<typeof createNuxt>,
) {
  return module({ ...defaults, ...options }, nuxt)
}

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
  })

  it('merges user options over the defaults', async () => {
    const options = await getOptions({ adminPath: '/cms' }, createNuxt())

    expect(options.adminPath).toBe('/cms')
    expect(options.uploadsDir).toBe('public/uploads')
  })

  it('puts adminPath in public runtime config and uploadsDir in private', async () => {
    const nuxt = createNuxt()

    await runModule({ adminPath: '/cms' }, nuxt)

    expect(nuxt.options.runtimeConfig.public.contentDashboard).toEqual({
      adminPath: '/cms',
    })
    expect(nuxt.options.runtimeConfig.contentDashboard).toMatchObject({
      adminPath: '/cms',
      uploadsDir: 'public/uploads',
    })
  })

  it('falls back to NUXT_CONTENT_DASHBOARD_* env vars', async () => {
    vi.stubEnv('NUXT_CONTENT_DASHBOARD_PASSWORD', 'env-password')
    vi.stubEnv('NUXT_CONTENT_DASHBOARD_SESSION_SECRET', 'env-secret')

    try {
      const nuxt = createNuxt()

      await runModule({}, nuxt)

      expect(nuxt.options.runtimeConfig.contentDashboard).toMatchObject({
        password: 'env-password',
        sessionSecret: 'env-secret',
      })
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
