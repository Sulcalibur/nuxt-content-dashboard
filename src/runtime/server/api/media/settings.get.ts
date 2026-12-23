import { defineEventHandler } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import type { ResolvedMediaOptions } from '../../utils/media-config'
import { readMediaSettingsView } from '../../utils/media-settings'

export default defineEventHandler((event) => {
  dashboardRequireSession(event)
  const baseMedia = useRuntimeConfig().contentDashboard
    .media as unknown as ResolvedMediaOptions
  return readMediaSettingsView(baseMedia)
})
