import { defineEventHandler } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import { listContentDocuments } from '../../utils/documents'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir } = useRuntimeConfig().contentDashboard
  return { documents: await listContentDocuments(contentDir) }
})
