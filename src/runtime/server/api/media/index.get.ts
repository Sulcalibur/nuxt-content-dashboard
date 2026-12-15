import { defineEventHandler, getQuery } from 'h3'
import { dashboardRequireSession } from '../../utils/auth'
import {
  listMedia,
  mediaDestinationInfos,
  resolveMediaDestination,
} from '../../utils/media'
import { dashboardMedia } from '../../utils/media-options'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const mediaOptions = dashboardMedia()

  const destination = resolveMediaDestination(
    mediaOptions,
    getQuery(event).destination,
  )
  const listing = await listMedia(destination)

  return {
    destinations: mediaDestinationInfos(mediaOptions),
    destination: destination.id,
    maxSize: mediaOptions.maxSize,
    ...listing,
  }
})
