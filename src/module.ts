import { isAbsolute, relative, resolve, sep } from 'node:path'
import { readFile } from 'node:fs/promises'
import {
  addComponent,
  addComponentsDir,
  addImportsDir,
  addServerHandler,
  addTemplate,
  createResolver,
  defineNuxtModule,
  extendPages,
  hasNuxtModule,
  resolvePath,
  useLogger,
} from '@nuxt/kit'
import {
  mediaCredentialEnvNames,
  type MediaDestination,
  type MediaLocalDestination,
  type MediaOptions,
  type MediaS3Destination,
  type ResolvedMediaDestination,
  type ResolvedMediaLocalDestination,
  type ResolvedMediaOptions,
  type ResolvedMediaS3Destination,
} from './runtime/server/utils/media-config'
import {
  discoverContentComponents,
  mergePaletteComponents,
} from './palette-discovery'
import {
  discoverLayouts,
  discoverPageTypes,
  mergeDiscoveredPageTypes,
} from './page-type-discovery'
import { tailwindSourcePlugin } from './tailwind-source'
import { DASHBOARD_STYLESHEET, dashboardCss } from './dashboard-css'
import type { PaletteComponentOption } from './runtime/app/utils/palette'
import {
  resolvePageTypes,
  type PageTypeOptions,
} from './runtime/app/utils/page-types'
import {
  resolveContentRepositoryOptions,
  type ContentRepositoryOptions,
} from './runtime/server/utils/repository-config'

export type {
  MediaDestination,
  MediaLocalDestination,
  MediaOptions,
  MediaS3Destination,
} from './runtime/server/utils/media-config'
export type { PaletteComponentOption } from './runtime/app/utils/palette'
export type {
  ContentRepositoryOptions,
  ResolvedContentRepositoryOptions,
} from './runtime/server/utils/repository-config'
export type {
  PageFieldOptions,
  PageFieldType,
  PageTypeCreateOptions,
  PageTypeFrontmatterValue,
  PageTypeLayoutTab,
  PageTypeOptions,
  ResolvedPageField,
  ResolvedPageType,
} from './runtime/app/utils/page-types'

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
   * Where the dashboard stores content at runtime. The default uses the local
   * checkout. Use `driver: 'github'` for Cloudflare Workers or Pages Functions;
   * edits are committed through the GitHub API and can trigger a deployment.
   */
  repository?: ContentRepositoryOptions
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
  /**
   * Where uploads can go. With no destinations, uploads go to `public/uploads`
   * and are committed to Git.
   */
  media: MediaOptions
  /**
   * How the preview renders the document.
   */
  preview: PreviewOptions
  /**
   * Extra entries for the component palette, for components the dashboard
   * cannot discover (global components, for example). Entries from the host's
   * `components/content/` directory are found automatically.
   */
  components: PaletteComponentOption[]
  /**
   * Page types: per-type editing forms, layout and create templates. Without
   * them every document uses the generic form derived from its collection.
   */
  types: Record<string, PageTypeOptions>
}

export interface PreviewOptions {
  /**
   * Class of the element that wraps the site-style preview, matching the host's
   * article markup.
   * @default 'prose'
   */
  wrapperClass: string
}

type ServerMethod = 'get' | 'post' | 'put' | 'patch' | 'delete'

const DEFAULT_MEDIA_MAX_SIZE = 10 * 1024 * 1024

const DEFAULT_MEDIA_DESTINATION: MediaLocalDestination = {
  id: 'uploads',
  label: 'Uploads',
  driver: 'local',
  dir: 'public/uploads',
}

const DESTINATION_ID = /^\w[\w-]{0,39}$/

function normalizeAdminPath(adminPath: string): string {
  const withLeadingSlash = adminPath.startsWith('/') ? adminPath : `/${adminPath}`
  if (withLeadingSlash.length <= 1) return withLeadingSlash
  return withLeadingSlash.replace(/\/+$/, '')
}

function toPosix(path: string): string {
  return path.split(sep).join('/')
}

/** A site-relative URL prefix with no trailing slash; `/` stays `/`. */
function urlPrefix(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '')
  if (!trimmed) return '/'
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

/** The URL a directory inside `public/` is served from, or null when it is elsewhere. */
function derivePublicPath(rootDir: string, dir: string): string | null {
  const relativePath = toPosix(relative(resolve(rootDir, 'public'), dir))
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) return null
  return urlPrefix(relativePath ? `/${relativePath}` : '/')
}

function mediaConfigError(destination: MediaDestination, problem: string): Error {
  return new Error(
    `contentDashboard.media.destinations: "${destination.id}" ${problem}`,
  )
}

function resolveLocalDestination(
  rootDir: string,
  destination: MediaLocalDestination,
): ResolvedMediaLocalDestination {
  const dir = resolve(rootDir, destination.dir)
  const publicPath = destination.publicPath
    ? urlPrefix(destination.publicPath)
    : derivePublicPath(rootDir, dir)
  if (publicPath === null) {
    throw mediaConfigError(
      destination,
      `writes to ${dir}, which is outside ${resolve(rootDir, 'public')}. Move it under public/ or set publicPath to the URL prefix it is served from.`,
    )
  }
  return {
    id: destination.id,
    label: destination.label || destination.id,
    driver: 'local',
    dir,
    publicPath,
    git: destination.git ?? true,
  }
}

/**
 * Nuxt UI does not add a stylesheet: the host is expected to have a CSS
 * entry that imports `tailwindcss` and `@nuxt/ui`. That entry is also where
 * the dashboard's Tailwind source is appended (see `tailwind-source.ts`), so
 * without one the dashboard renders unstyled. When the host has no such
 * entry, add one, so a working dashboard does not depend on a line the host
 * could forget.
 */
async function ensureTailwindStylesheet(nuxt: {
  options: { css?: Array<string | Record<string, unknown>> }
}): Promise<void> {
  for (const entry of nuxt.options.css ?? []) {
    if (typeof entry !== 'string') continue
    const path = await resolvePath(entry).catch(() => undefined)
    const code = path ? await readFile(path, 'utf-8').catch(() => '') : ''
    if (/@import\s+["']tailwindcss["']/.test(code)) return
  }

  nuxt.options.css ??= []
  nuxt.options.css.push(
    addTemplate({
      filename: 'nuxt-content-dashboard-tailwind.css',
      write: true,
      getContents: () => "@import 'tailwindcss';\n@import '@nuxt/ui';\n",
    }).dst,
  )
}

function resolveS3Destination(
  destination: MediaS3Destination,
): ResolvedMediaS3Destination {
  const bucket = destination.bucket?.trim()
  if (!bucket) throw mediaConfigError(destination, 'needs a bucket.')

  const publicUrl = destination.publicUrl?.trim().replace(/\/+$/, '')
  if (!publicUrl) {
    throw mediaConfigError(
      destination,
      'needs publicUrl, the base URL its objects are served from (an R2 custom domain, a CDN or an S3 website URL).',
    )
  }

  const endpoint = destination.endpoint?.trim().replace(/\/+$/, '') || null
  const region = destination.region?.trim() || (endpoint ? 'auto' : '')
  if (!region) {
    throw mediaConfigError(
      destination,
      'needs a region. Cloudflare R2 uses region "auto" with an endpoint.',
    )
  }

  return {
    id: destination.id,
    label: destination.label || destination.id,
    driver: 's3',
    bucket,
    prefix: (destination.prefix ?? '').replace(/^\/+|\/+$/g, ''),
    endpoint,
    region,
    publicUrl,
    forcePathStyle: destination.forcePathStyle,
    accessKeyId: destination.accessKeyId,
    secretAccessKey: destination.secretAccessKey,
  }
}

/**
 * Fills in the media defaults and resolves every destination. Exported so the
 * rules can be tested without a Nuxt build.
 */
export function resolveMediaOptions(
  media: MediaOptions | undefined,
  rootDir: string,
): ResolvedMediaOptions {
  const destinations =
    media?.destinations?.length ? media.destinations : [DEFAULT_MEDIA_DESTINATION]
  const maxSize = media?.maxSize ?? DEFAULT_MEDIA_MAX_SIZE
  if (!Number.isInteger(maxSize) || maxSize <= 0) {
    throw new Error(
      'contentDashboard.media.maxSize must be a whole number of bytes.',
    )
  }

  const ids = new Set<string>()
  const resolved = destinations.map((destination): ResolvedMediaDestination => {
    if (!destination?.id || !DESTINATION_ID.test(destination.id)) {
      throw new Error(
        `contentDashboard.media.destinations: "${destination?.id}" is not a valid id. Use letters, digits, "-" and "_", starting with a letter or digit.`,
      )
    }
    if (ids.has(destination.id)) {
      throw mediaConfigError(destination, 'is used by more than one destination.')
    }
    ids.add(destination.id)

    if (destination.driver === 'local') {
      return resolveLocalDestination(rootDir, destination)
    }
    if (destination.driver === 's3') {
      return resolveS3Destination(destination)
    }
    throw mediaConfigError(
      destination,
      `has an unknown driver "${String((destination as { driver?: unknown }).driver)}". Use "local" or "s3".`,
    )
  })

  return {
    destinations: resolved,
    maxSize,
    svg: media?.svg === 'allow' ? 'allow' : 'block',
  }
}

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-content-dashboard',
    configKey: 'contentDashboard',
  },
  defaults: {
    adminPath: '/admin',
    contentDir: 'content',
    repository: { driver: 'filesystem' },
    password: undefined,
    sessionSecret: undefined,
    deployHookUrl: undefined,
    gitPush: true,
    // Resolved in setup: an array default would be concatenated with the
    // user's destinations instead of replaced.
    media: { destinations: [], maxSize: DEFAULT_MEDIA_MAX_SIZE, svg: 'block' },
    preview: { wrapperClass: 'prose' },
    // Resolved in setup, like media.destinations: an array default would be
    // concatenated with the user's entries instead of replaced.
    components: [],
    types: {},
  },
  async setup(options, nuxt) {
    const logger = useLogger('nuxt-content-dashboard')
    const { resolve: runtimeResolve } = createResolver(import.meta.url)

    const adminPath = normalizeAdminPath(options.adminPath)
    const contentDir = resolve(nuxt.options.rootDir, options.contentDir)
    const repository = resolveContentRepositoryOptions(
      options.repository,
      options.contentDir,
    )
    const media = resolveMediaOptions(options.media, nuxt.options.rootDir)
    if (
      repository.driver === 'github' &&
      media.destinations.some((destination) => destination.driver === 'local')
    ) {
      throw new Error(
        'contentDashboard.repository.driver "github" cannot use local media destinations. Configure an S3-compatible destination such as Cloudflare R2.',
      )
    }
    const srcDirs = (nuxt.options._layers ?? [])
      .map((layer) => layer.config.srcDir)
      .filter((srcDir): srcDir is string => typeof srcDir === 'string')
    const layouts = await discoverLayouts(srcDirs)
    const discoveredTypes = await discoverPageTypes(srcDirs, contentDir, layouts)
    const pageTypes = resolvePageTypes(
      mergeDiscoveredPageTypes(discoveredTypes, options.types),
    )

    // A media field can only point at a destination the host configured.
    const destinationIds = new Set(media.destinations.map((destination) => destination.id))
    for (const type of pageTypes) {
      for (const field of Object.values(type.fields)) {
        if (field.type !== 'media' || !field.destination) continue
        if (!destinationIds.has(field.destination)) {
          throw new Error(
            `contentDashboard.types.${type.id}.fields.${field.key}: media destination "${field.destination}" is not configured in contentDashboard.media.destinations.`,
          )
        }
      }
    }

    // Components in `components/content/` are the ones Nuxt Content makes
    // available to Markdown. They are read here, at build time, the same
    // moment Nuxt Content registers that directory.
    const palette = mergePaletteComponents(
      await discoverContentComponents(srcDirs),
      options.components,
    )

    // The MDC preview and the collection schema endpoint both need
    // @nuxt/content's virtual modules, so they are only registered when the
    // host app has it.
    const hasContent =
      (nuxt.options.modules ?? []).some((entry) => {
        const name = Array.isArray(entry) ? entry[0] : entry
        return name === '@nuxt/content' || name === 'content'
      }) || hasNuxtModule('@nuxt/content', nuxt)

    // Read the env vars here as well as through runtimeConfig so they also
    // apply at build time (module setup does not run through the runtime
    // config loader).
    const password =
      options.password ?? process.env.NUXT_CONTENT_DASHBOARD_PASSWORD
    const sessionSecret =
      options.sessionSecret ?? process.env.NUXT_CONTENT_DASHBOARD_SESSION_SECRET
    const deployHookUrl =
      options.deployHookUrl ?? process.env.NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK

    // Public: the dashboard needs adminPath in the browser to build its links,
    // the preview needs its wrapper class, the palette its entries, and the
    // editor only asks for collection schemas when the host has @nuxt/content.
    nuxt.options.runtimeConfig.public.contentDashboard = {
      adminPath,
      content: hasContent,
      gitPush: options.gitPush,
      preview: { wrapperClass: options.preview.wrapperClass },
      palette,
      layouts,
      types: pageTypes,
    }

    // Private: never exposed to the client. contentDir and the media
    // destinations are server filesystem paths and bucket settings; password,
    // sessionSecret and deployHookUrl are server-only credentials. The
    // matching NUXT_CONTENT_DASHBOARD_* env vars override these at runtime.
    nuxt.options.runtimeConfig.contentDashboard = {
      adminPath,
      contentDir,
      rootDir: nuxt.options.rootDir,
      repository,
      deployHookUrl,
      gitPush: options.gitPush,
      password,
      sessionSecret,
      media,
    }

    if (!password) {
      logger.warn(
        'No dashboard password is set. Set NUXT_CONTENT_DASHBOARD_PASSWORD (or the password option), otherwise the admin login rejects every request.',
      )
    }

    for (const destination of media.destinations) {
      if (destination.driver !== 's3') continue
      const env = mediaCredentialEnvNames(destination.id)
      if (!destination.accessKeyId && !process.env[env.accessKeyId]) {
        logger.warn(
          `Media destination "${destination.id}" has no credentials. Set ${env.accessKeyId} and ${env.secretAccessKey}.`,
        )
      }
    }

    // The admin UI is built from Nuxt UI components; a host without it still
    // builds, but the dashboard renders unstyled and its controls lose their
    // behaviour, so say exactly what to install.
    if (!hasNuxtModule('@nuxt/ui', nuxt)) {
      logger.warn(
        '@nuxt/ui is not installed. The content dashboard UI is built with Nuxt UI components: run `nuxi module add ui` and add `@nuxt/ui` to your modules.',
      )
    } else {
      // Nuxt UI does not add its own stylesheet: the host is expected to have
      // a CSS entry that imports `tailwindcss` and `@nuxt/ui`, which is also
      // where the dashboard's Tailwind source is appended. A host that has
      // no such entry would get an unstyled dashboard, so add one for it
      // rather than leave the missing import as a trap.
      await ensureTailwindStylesheet(nuxt)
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

    // The dashboard's Tailwind source, added to the host's Tailwind
    // stylesheet, so a host does not have to declare it.
    nuxt.hook('vite:extendConfig', (config) => {
      // First, not last: Tailwind's own Vite plugin is a `pre` plugin too, and
      // in dev it reads the stylesheet before later plugins transform it.
      config.plugins?.unshift(tailwindSourcePlugin(runtimeResolve('./runtime/app')))
    })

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
    addApiHandler('/check', 'post', 'check.post')
    addApiHandler('/media', 'get', 'media/index.get')
    addApiHandler('/media', 'post', 'media/index.post')
    addApiHandler('/media', 'delete', 'media/index.delete')
    addApiHandler('/media/settings', 'get', 'media/settings.get')
    addApiHandler('/media/settings', 'put', 'media/settings.put')
    addApiHandler('/media/test', 'post', 'media/test.post')
    addApiHandler('/media/directories', 'post', 'media/directories.post')
    addApiHandler('/media/directories', 'patch', 'media/directories.patch')
    addApiHandler('/media/directories', 'delete', 'media/directories.delete')
    addApiHandler('/media/move', 'post', 'media/move.post')
    addApiHandler('/media/references', 'get', 'media/references.get')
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
    if (hasContent) {
      addApiHandler('/schema', 'get', 'schema.get')
    }

    // The dashboard's own surface, `color-scheme` and the DevTools toggle:
    // see `src/dashboard-css.ts`. Scoped to the admin pages by the class they
    // put on `<html>`; the rest of the host app is untouched.
    nuxt.options.css.push(
      addTemplate({
        filename: DASHBOARD_STYLESHEET,
        write: true,
        getContents: () => dashboardCss,
      }).dst,
    )

    // The preview always renders one component under this name: the MDC
    // renderer with @nuxt/content, the plain Markdown fallback without it.
    // Both live outside the scanned components directory, so an app never
    // compiles the one it cannot use.
    addComponent({
      name: 'AdminPreviewMdc',
      filePath: runtimeResolve(
        hasContent
          ? './runtime/app/mdc/AdminPreviewMdc.vue'
          : './runtime/app/components/AdminPreviewBasic.vue',
      ),
    })
  },
})
