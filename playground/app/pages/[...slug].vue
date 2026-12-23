<script setup lang="ts">
const route = useRoute()
const normalizedPath = route.path.replace(/\/+$/, '') || '/'

const { data: doc } = await useAsyncData(`doc-${normalizedPath}`, () =>
  queryCollection('content').path(normalizedPath).first(),
)

const { data: children } = await useAsyncData(`folder-${normalizedPath}`, async () => {
  if (doc.value || normalizedPath === '/') {
    return []
  }
  const docs = await queryCollection('content')
    .where('path', 'LIKE', `${normalizedPath}/%`)
    .all()
  return [...docs].sort((a, b) => (a.title || a.path).localeCompare(b.title || b.path))
})

if (!doc.value && !children.value?.length) {
  throw createError({ statusCode: 404, statusMessage: 'Document not found' })
}

const folderSegment = normalizedPath.split('/').filter(Boolean).pop() ?? 'Folder'
const folderTitle = folderSegment
  .replace(/[-_]+/g, ' ')
  .replace(/\b\w/g, char => char.toUpperCase())

useSeoMeta({
  title: doc.value?.title ?? folderTitle,
  description: doc.value?.description ?? `Documents in ${folderTitle}`,
})
</script>

<template>
  <article v-if="doc" class="prose">
    <p class="kicker">Document</p>
    <h1 class="title title--doc">{{ doc.title }}</h1>
    <ContentRenderer :value="doc" />
  </article>
  <article v-else-if="children?.length" class="prose">
    <p class="kicker">Folder</p>
    <h1 class="title title--doc">{{ folderTitle }}</h1>
    <ul>
      <li v-for="child in children" :key="child.path">
        <NuxtLink :to="child.path">{{ child.title || child.path }}</NuxtLink>
      </li>
    </ul>
  </article>
</template>
