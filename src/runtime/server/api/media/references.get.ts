import { defineEventHandler, getQuery } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import { findMediaReferences } from '../../utils/documents'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir } = useRuntimeConfig().contentDashboard
  const query = getQuery(event)
  const url = typeof query.url === 'string' ? query.url : ''
  const path = typeof query.path === 'string' ? query.path : ''
  const references = await findMediaReferences(contentDir, [url, path].filter(Boolean))
  return { references }
})
