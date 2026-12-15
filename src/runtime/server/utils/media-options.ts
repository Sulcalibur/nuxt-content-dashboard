import { useRuntimeConfig } from '#imports'
import type { ResolvedMediaOptions } from './media-config'

/**
 * The resolved media options from private runtime config.
 *
 * Nuxt widens union types when it generates the runtime-config types (every
 * property becomes optional and literal unions become `string`), so the shape
 * is asserted here, once, instead of in every handler.
 */
export function dashboardMedia(): ResolvedMediaOptions {
  return useRuntimeConfig().contentDashboard
    .media as unknown as ResolvedMediaOptions
}
