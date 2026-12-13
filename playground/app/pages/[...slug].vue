<script setup lang="ts">
const route = useRoute()
const { data: doc } = await useAsyncData(`doc-${route.path}`, () =>
  queryCollection('content').path(route.path).first(),
)

if (!doc.value) {
  throw createError({ statusCode: 404, statusMessage: 'Document not found' })
}

useSeoMeta({ title: doc.value.title, description: doc.value.description })
</script>

<template>
  <article v-if="doc" class="prose">
    <p class="kicker">Document</p>
    <h1 class="title title--doc">{{ doc.title }}</h1>
    <ContentRenderer :value="doc" />
  </article>
</template>
