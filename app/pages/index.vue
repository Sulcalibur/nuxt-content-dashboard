<script setup lang="ts">
const { data: docs } = await useAsyncData('home-docs', () =>
  queryCollection('content').order('path', 'ASC').all(),
)

useSeoMeta({ title: 'Nuxt CMS' })
</script>

<template>
  <section>
    <p class="kicker">01 / Overview</p>
    <h1 class="title">Content, in files.</h1>
    <p class="lede">
      A small CMS built on <strong>Nuxt Content</strong>. Every document under
      <code>content/</code> is rendered from Markdown or JSON, with no database to
      run and no admin to maintain.
    </p>

    <ul class="doc-list">
      <li v-for="doc in docs ?? []" :key="doc.path" class="doc">
        <NuxtLink :to="doc.path" class="doc-link">
          <span class="doc-title">{{ doc.title }}</span>
          <span class="doc-path">{{ doc.path }}</span>
          <span class="doc-arw" aria-hidden="true">→</span>
        </NuxtLink>
        <p v-if="doc.description" class="doc-desc">{{ doc.description }}</p>
      </li>
    </ul>
  </section>
</template>
