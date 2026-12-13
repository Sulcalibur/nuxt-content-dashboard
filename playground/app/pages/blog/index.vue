<script setup lang="ts">
const { data: posts } = await useAsyncData('blog-index', () =>
  queryCollection('content').where('path', 'LIKE', '/blog/%').order('date', 'DESC').all(),
)

useSeoMeta({ title: 'Blog', description: 'Every post, newest first.' })
</script>

<template>
  <section>
    <p class="kicker">Writing</p>
    <h1 class="title">Blog</h1>
    <ul class="post-list">
      <li v-for="post in posts ?? []" :key="post.path" class="post">
        <NuxtLink :to="post.path" class="post-link">
          <span class="post-title">{{ post.title }}</span>
          <span class="post-date">{{ post.date }}</span>
        </NuxtLink>
        <p v-if="post.description" class="post-desc">{{ post.description }}</p>
      </li>
    </ul>
  </section>
</template>
