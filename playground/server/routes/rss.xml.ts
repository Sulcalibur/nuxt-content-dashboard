export default defineEventHandler(async (event) => {
  const siteUrl =
    (useRuntimeConfig(event).public.siteUrl as string | undefined) ??
    'https://sulcalibur.com'
  const posts = await queryCollection(event, 'content').where('path', 'LIKE', '/blog/%').order('date', 'DESC').all()

  const items = posts
    .map(
      (post) => `    <item>
      <title>${escapeXml(post.title ?? post.path)}</title>
      <link>${siteUrl}${post.path}</link>
      <guid>${siteUrl}${post.path}</guid>
      <pubDate>${post.date ? new Date(post.date).toUTCString() : ''}</pubDate>
      <description>${escapeXml(post.description ?? '')}</description>
    </item>`,
    )
    .join('\n')

  setHeader(event, 'content-type', 'application/rss+xml; charset=utf-8')

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Sulcalibur</title>
    <link>${siteUrl}</link>
    <description>Writing, photos and notes from Sulcalibur.</description>
    <atom:link href="${siteUrl}/rss.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>`
})

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (char) => `&#${char.charCodeAt(0)};`)
}
