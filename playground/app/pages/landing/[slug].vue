<script setup lang="ts">
const route = useRoute()
const slug = computed(() => route.params.slug as string)

const { data: page } = await useAsyncData(`landing-${slug.value}`, async () => {
  const entries = await queryCollection('landing').all()
  const entry = entries.find((item) => item.stem?.endsWith(`/${slug.value}`) || item.id?.includes(`/${slug.value}.`))
  if (!entry) return undefined
  // Data collections wrap the JSON payload in `meta`; fall back to the
  // document itself if Nuxt Content flattens it in a future version.
  return { ...entry, fields: (entry.meta ?? entry) as Record<string, unknown> }
})

if (!page.value) {
  throw createError({ statusCode: 404, statusMessage: 'Landing page not found' })
}

const title = computed(() =>
  String(page.value?.fields.heroTitle ?? slug.value).replace(/<[^>]+>/g, ''),
)

useSeoMeta({ title })
</script>

<template>
  <section v-if="page" class="landing">
    <p class="kicker">Landing · {{ slug }}</p>
    <h1 class="title">{{ title }}</h1>
    <p v-if="page.fields.heroSubtitle" class="lede">{{ page.fields.heroSubtitle }}</p>
    <pre class="landing-json">{{ JSON.stringify(page.fields, null, 2) }}</pre>
  </section>
</template>
