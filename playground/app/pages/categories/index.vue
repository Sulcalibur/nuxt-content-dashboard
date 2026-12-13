<script setup lang="ts">
type Category = { name: string; slug: string; description: string; color: string }

const { data: categories } = await useAsyncData('categories', async () => {
  const entries = await queryCollection('categories').all()
  // Data collections wrap the JSON payload in `meta`; fall back to the
  // document itself if Nuxt Content flattens it in a future version.
  return entries.map((entry) => (entry.meta ?? entry) as unknown as Category)
})

useSeoMeta({ title: 'Categories' })
</script>

<template>
  <section>
    <p class="kicker">Index</p>
    <h1 class="title">Categories</h1>
    <ul class="category-grid">
      <li v-for="category in categories ?? []" :key="category.slug">
        <NuxtLink :to="`/categories/${category.slug}`" class="category-card">
          <span class="category-name">{{ category.name }}</span>
          <span class="category-desc">{{ category.description }}</span>
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
