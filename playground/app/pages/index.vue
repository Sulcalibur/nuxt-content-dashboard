<script setup lang="ts">
type SocialLink = { url: string; displayName: string; active: boolean }

const { data: settings } = await useAsyncData('site-settings', async () => {
  const entries = await queryCollection('landing').all()
  const entry = entries.find((item) => item.stem?.endsWith('/site-settings'))
  if (!entry) return undefined
  // Data collections wrap the JSON payload in `meta`; fall back to the
  // document itself if Nuxt Content flattens it in a future version.
  return (entry.meta ?? entry) as Record<string, unknown>
})

const { data: posts } = await useAsyncData('home-posts', () =>
  queryCollection('content')
    .where('path', 'LIKE', '/blog/%')
    .order('date', 'DESC')
    .limit(5)
    .all(),
)

const { data: homeDoc } = await useAsyncData('home-index', () =>
  queryCollection('content').path('/').first(),
)

const meta = computed<Record<string, unknown>>(() => settings.value ?? {})
const heroSubtitle = computed(() => String(meta.value.heroSubtitle ?? ''))

// The title is authored with an inline <span class="highlight">. Parse just
// that one tag instead of rendering raw HTML with v-html.
const heroTitleSegments = computed(() => {
  const title = String(meta.value.heroTitle ?? 'Sulcalibur')
  return title.split(/(<span class="highlight">.*?<\/span>)/g).filter(Boolean).map((part) => {
    const match = /^<span class="highlight">(.*?)<\/span>$/.exec(part)
    return { text: match ? match[1] : part, highlight: Boolean(match) }
  })
})

const socialLinks = computed(
  () =>
    (meta.value.socialLinks as SocialLink[] | undefined)?.filter(
      (link) => link.active,
    ) ?? [],
)

useSeoMeta({ title: 'Sulcalibur', description: heroSubtitle })
</script>

<template>
  <section class="home">
    <p class="kicker">Garden</p>
    <h1 class="title">
      <template v-for="(segment, index) in heroTitleSegments" :key="index">
        <span v-if="segment.highlight" class="highlight">{{ segment.text }}</span>
        <template v-else>{{ segment.text }}</template>
      </template>
    </h1>
    <p class="lede">{{ heroSubtitle }}</p>
    <p v-if="meta.statusText" class="status">{{ meta.statusText }}</p>

    <ul v-if="socialLinks.length" class="socials">
      <li v-for="link in socialLinks" :key="link.url">
        <a :href="link.url" rel="me noopener" target="_blank">{{ link.displayName }}</a>
      </li>
    </ul>

    <div v-if="homeDoc" class="prose my-8">
      <ContentRenderer :value="homeDoc" />
    </div>

    <h2 class="section-title">Latest writing</h2>
    <ul class="post-list">
      <li v-for="post in posts ?? []" :key="post.path" class="post">
        <NuxtLink :to="post.path" class="post-link">
          <span class="post-title">{{ post.title }}</span>
          <span class="post-date">{{ post.date }}</span>
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
