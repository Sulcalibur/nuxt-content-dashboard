import { useRuntimeConfig } from '#imports'
import type { ResolvedMediaOptions } from './media-config'
import { applyMediaEnvOverrides } from './media-settings'

/**
 * The resolved media options from private runtime config, merged with any
 * runtime `NUXT_CONTENT_DASHBOARD_MEDIA_*` environment overrides.
 */
export function dashboardMedia(): ResolvedMediaOptions {
  const base = useRuntimeConfig().contentDashboard
    .media as unknown as ResolvedMediaOptions
  return applyMediaEnvOverrides(base)
}
