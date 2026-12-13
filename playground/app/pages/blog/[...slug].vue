<script setup lang="ts">
const route = useRoute()
const { data: post } = await useAsyncData(`blog-${route.path}`, () =>
  queryCollection('content').path(route.path).first(),
)

if (!post.value) {
  throw createError({ statusCode: 404, statusMessage: 'Post not found' })
}

useSeoMeta({
  title: post.value.title,
  description: post.value.description,
  ogType: 'article',
})
</script>

<template>
  <article v-if="post" class="prose">
    <p class="kicker">Blog · {{ post.date }}</p>
    <h1 class="title title--doc">{{ post.title }}</h1>
    <ul v-if="post.categories?.length" class="tags">
      <li v-for="category in post.categories" :key="category">
        <NuxtLink :to="`/categories/${category}`">{{ category }}</NuxtLink>
      </li>
    </ul>
    <ContentRenderer :value="post" />
  </article>
</template>
