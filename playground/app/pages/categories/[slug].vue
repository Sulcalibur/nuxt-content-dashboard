<script setup lang="ts">
type Category = { name: string; slug: string; description: string; color: string }

const route = useRoute()
const slug = computed(() => route.params.slug as string)

const { data: category } = await useAsyncData(`category-${slug.value}`, async () => {
  const entries = await queryCollection('categories').all()
  const found = entries
    .map((entry) => (entry.meta ?? entry) as unknown as Category)
    .find((entry) => entry.slug === slug.value)
  return found
})

const { data: posts } = await useAsyncData(`category-posts-${slug.value}`, () =>
  queryCollection('content')
    .where('path', 'LIKE', '/blog/%')
    .where('categories', 'LIKE', `%${slug.value}%`)
    .order('date', 'DESC')
    .all(),
)

if (!category.value) {
  throw createError({ statusCode: 404, statusMessage: 'Category not found' })
}

useSeoMeta({ title: category.value.name, description: category.value.description })
</script>

<template>
  <section v-if="category">
    <p class="kicker">Category</p>
    <h1 class="title">{{ category.name }}</h1>
    <p class="lede">{{ category.description }}</p>
    <ul class="post-list">
      <li v-for="post in posts ?? []" :key="post.path" class="post">
        <NuxtLink :to="post.path" class="post-link">
          <span class="post-title">{{ post.title }}</span>
          <span class="post-date">{{ post.date }}</span>
        </NuxtLink>
      </li>
      <li v-if="!posts?.length" class="muted">No posts in this category yet.</li>
    </ul>
  </section>
</template>
