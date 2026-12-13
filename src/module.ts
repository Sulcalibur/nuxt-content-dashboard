import { defineNuxtModule } from '@nuxt/kit'

export interface ModuleOptions {
  /**
   * Where the dashboard is mounted.
   * @default '/admin'
   */
  adminPath: string
  /**
   * Shared dashboard password. Prefer `NUXT_CONTENT_DASHBOARD_PASSWORD`;
   * this option exists as a fallback for local development only.
   */
  password?: string
  /**
   * Secret used to sign the session cookie. Prefer
   * `NUXT_CONTENT_DASHBOARD_SESSION_SECRET`.
   */
  sessionSecret?: string
  /**
   * Directory (relative to the Nuxt root) where media uploads are written.
   * @default 'public/uploads'
   */
  uploadsDir: string
  /**
   * Maximum upload size in bytes.
   * @default 10 * 1024 * 1024 (10MB)
   */
  maxUploadSize: number
}

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-content-dashboard',
    configKey: 'contentDashboard',
  },
  defaults: {
    adminPath: '/admin',
    password: undefined,
    sessionSecret: undefined,
    uploadsDir: 'public/uploads',
    maxUploadSize: 10 * 1024 * 1024,
  },
  setup(options, nuxt) {
    // Read the env vars here as well as through runtimeConfig so they also
    // apply at build time (module setup does not run through the runtime
    // config loader).
    const password =
      options.password ?? process.env.NUXT_CONTENT_DASHBOARD_PASSWORD
    const sessionSecret =
      options.sessionSecret ?? process.env.NUXT_CONTENT_DASHBOARD_SESSION_SECRET

    // Public: the dashboard needs adminPath in the browser to build its links.
    nuxt.options.runtimeConfig.public.contentDashboard = {
      adminPath: options.adminPath,
    }

    // Private: never exposed to the client. uploadsDir is a server filesystem
    // path; password/sessionSecret are server-only credentials. The matching
    // NUXT_CONTENT_DASHBOARD_* env vars override these at runtime.
    nuxt.options.runtimeConfig.contentDashboard = {
      adminPath: options.adminPath,
      uploadsDir: options.uploadsDir,
      password,
      sessionSecret,
    }
  },
})
