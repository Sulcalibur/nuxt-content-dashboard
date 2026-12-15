import { resolve } from 'node:path'
import {
  addComponentsDir,
  addImportsDir,
  addServerHandler,
  createResolver,
  defineNuxtModule,
  extendPages,
  hasNuxtModule,
  useLogger,
} from '@nuxt/kit'

export interface ModuleOptions {
  /**
   * Where the dashboard is mounted.
   * @default '/admin'
   */
  adminPath: string
  /**
   * Directory of documents the dashboard edits. Relative paths are resolved
   * from the Nuxt root directory.
   * @default '<rootDir>/content'
   */
  contentDir: string
  /**
   * Shared dashboard password. Prefer `NUXT_CONTENT_DASHBOARD_PASSWORD`;
   * this option exists as a fallback for local development only.
   */
  password?: string
  /**
   * Secret used to sign the session cookie. Prefer
   * `NUXT_CONTENT_DASHBOARD_SESSION_SECRET`; when absent it is derived from
   * the password so local development works with one variable.
   */
  sessionSecret?: string
  /**
   * URL POSTed after a successful Git push (for example a Coolify deploy
   * webhook). Prefer `NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK`.
   */
  deployHookUrl?: string
  /**
   * Push the content commit when the current branch has a remote upstream.
   * @default true
   */
  gitPush: boolean
}

type ServerMethod = 'get' | 'post' | 'put' | 'delete'

function normalizeAdminPath(adminPath: string): string {
  const withLeadingSlash = adminPath.startsWith('/') ? adminPath : `/${adminPath}`
  if (withLeadingSlash.length <= 1) return withLeadingSlash
  return withLeadingSlash.replace(/\/+$/, '')
}

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-content-dashboard',
    configKey: 'contentDashboard',
  },
  defaults: {
    adminPath: '/admin',
    contentDir: 'content',
    password: undefined,
    sessionSecret: undefined,
    deployHookUrl: undefined,
    gitPush: true,
  },
  setup(options, nuxt) {
    const logger = useLogger('nuxt-content-dashboard')
    const { resolve: runtimeResolve } = createResolver(import.meta.url)

    const adminPath = normalizeAdminPath(options.adminPath)
    const contentDir = resolve(nuxt.options.rootDir, options.contentDir)

    // Read the env vars here as well as through runtimeConfig so they also
    // apply at build time (module setup does not run through the runtime
    // config loader).
    const password =
      options.password ?? process.env.NUXT_CONTENT_DASHBOARD_PASSWORD
    const sessionSecret =
      options.sessionSecret ?? process.env.NUXT_CONTENT_DASHBOARD_SESSION_SECRET
    const deployHookUrl =
      options.deployHookUrl ?? process.env.NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK

    // Public: the dashboard needs adminPath in the browser to build its links.
    nuxt.options.runtimeConfig.public.contentDashboard = {
      adminPath,
    }

    // Private: never exposed to the client. contentDir is a server filesystem
    // path; password, sessionSecret and deployHookUrl are server-only
    // credentials. The matching NUXT_CONTENT_DASHBOARD_* env vars override
    // these at runtime.
    nuxt.options.runtimeConfig.contentDashboard = {
      adminPath,
      contentDir,
      deployHookUrl,
      gitPush: options.gitPush,
      password,
      sessionSecret,
    }

    if (!password) {
      logger.warn(
        'No dashboard password is set. Set NUXT_CONTENT_DASHBOARD_PASSWORD (or the password option), otherwise the admin login rejects every request.',
      )
    }

    // The admin UI is built from Nuxt UI components; a host without it still
    // builds, but the dashboard renders unstyled and its controls lose their
    // behaviour, so say exactly what to install.
    if (!hasNuxtModule('@nuxt/ui', nuxt)) {
      logger.warn(
        '@nuxt/ui is not installed. The content dashboard UI is built with Nuxt UI components: run `npx nuxi module add ui` and add `@nuxt/ui` to your modules.',
      )
    }

    extendPages((pages) => {
      pages.push({
        name: 'content-dashboard',
        path: adminPath,
        file: runtimeResolve('./runtime/app/pages/admin/index.vue'),
      })
      pages.push({
        name: 'content-dashboard-login',
        path: `${adminPath === '/' ? '' : adminPath}/login`,
        file: runtimeResolve('./runtime/app/pages/admin/login.vue'),
      })
    })

    addComponentsDir({
      path: runtimeResolve('./runtime/app/components'),
      pathPrefix: false,
    })
    addImportsDir(runtimeResolve('./runtime/app/composables'))

    const addApiHandler = (
      route: string,
      method: ServerMethod,
      handler: string,
    ) => {
      addServerHandler({
        route: `/api/content-dashboard${route}`,
        method,
        handler: runtimeResolve(`./runtime/server/api/${handler}`),
      })
    }

    addApiHandler('/login', 'post', 'login.post')
    addApiHandler('/logout', 'post', 'logout.post')
    addApiHandler('/session', 'get', 'session.get')
    addApiHandler('/search', 'get', 'search.get')
    addApiHandler('/media', 'get', 'media/index.get')
    addApiHandler('/media', 'post', 'media/index.post')
    addApiHandler('/media', 'delete', 'media/index.delete')
    addApiHandler('/documents', 'get', 'documents/index.get')
    addApiHandler('/documents', 'post', 'documents/index.post')
    addApiHandler('/documents/**:path', 'get', 'documents/[...path].get')
    addApiHandler('/documents/**:path', 'put', 'documents/[...path].put')
    addApiHandler('/documents/**:path', 'delete', 'documents/[...path].delete')
    // A `/documents/**:path/rename` route would never be reached: the router
    // returns the first wildcard match, so the rename handler is the POST
    // method of the same wildcard route and validates the `/rename` suffix.
    addApiHandler('/documents/**:path', 'post', 'documents/[...path]/rename.post')

    // Collection schema lookup needs @nuxt/content's virtual manifest, so it
    // is only registered when the host app has Nuxt Content installed.
    const hasContent = (nuxt.options.modules ?? []).some((entry) => {
      const name = Array.isArray(entry) ? entry[0] : entry
      return name === '@nuxt/content' || name === 'content'
    })
    if (hasContent || hasNuxtModule('@nuxt/content', nuxt)) {
      addApiHandler('/schema', 'get', 'schema.get')
    }
  },
})
