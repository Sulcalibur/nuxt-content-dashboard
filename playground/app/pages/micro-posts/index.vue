<script setup lang="ts">
const { data: posts } = await useAsyncData('micro-posts', () =>
  queryCollection('content').where('path', 'LIKE', '/micro-posts/%').order('date', 'DESC').all(),
)

useSeoMeta({ title: 'Micro posts' })
</script>

<template>
  <section>
    <p class="kicker">Short notes</p>
    <h1 class="title">Micro posts</h1>
    <ol class="micro-list">
      <li v-for="post in posts ?? []" :key="post.path" class="micro">
        <span class="post-date">{{ post.date }}</span>
        <div class="micro-body">
          <ContentRenderer :value="post" />
          <a v-if="post.bluesky" :href="post.bluesky" target="_blank" rel="noopener" class="micro-link">View on Bluesky</a>
        </div>
      </li>
    </ol>
  </section>
</template>
