<script setup lang="ts">
const { data: posts } = await useAsyncData('posts', () =>
  queryCollection('content')
    .where('path', 'LIKE', '/blog/%')
    .order('date', 'DESC')
    .all(),
)
</script>

<template>
  <div>
    <h1>Example Site</h1>
    <p>A minimal site for trying the content dashboard. Sign in at <NuxtLink to="/admin">/admin</NuxtLink>.</p>
    <ul>
      <li v-for="post in posts" :key="post.path">
        <NuxtLink :to="post.path">{{ post.title }}</NuxtLink>
      </li>
    </ul>
  </div>
</template>
