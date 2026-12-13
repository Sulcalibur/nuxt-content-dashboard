<script setup lang="ts">
const { data: photos } = await useAsyncData('photos', () =>
  queryCollection('content').where('path', 'LIKE', '/photos/%').order('date', 'DESC').all(),
)

useSeoMeta({ title: 'Photos' })
</script>

<template>
  <section>
    <p class="kicker">Gallery</p>
    <h1 class="title">Photos</h1>
    <ul class="photo-grid">
      <li v-for="photo in photos ?? []" :key="photo.path" class="photo">
        <NuxtImg v-if="photo.image" :src="photo.image" :alt="photo.alt ?? photo.title ?? ''" width="480" height="320" />
        <h2 class="photo-title">{{ photo.title }}</h2>
        <p v-if="photo.description" class="muted">{{ photo.description }}</p>
        <p v-if="photo.location" class="muted">{{ photo.location }}</p>
      </li>
    </ul>
  </section>
</template>
