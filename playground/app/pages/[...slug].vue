<script setup lang="ts">
const route = useRoute()
const normalizedPath = route.path.replace(/\/+$/, '') || '/'

const { data: page } = await useAsyncData(`doc-${normalizedPath}`, () =>
  queryCollection('content').path(normalizedPath).first(),
)

const { data: children } = await useAsyncData(`folder-${normalizedPath}`, async () => {
  if (page.value || normalizedPath === '/') {
    return []
  }
  const docs = await queryCollection('content')
    .where('path', 'LIKE', `${normalizedPath}/%`)
    .all()
  return [...docs].sort((a, b) => (a.title || a.path).localeCompare(b.title || b.path))
})

const folderSegment = normalizedPath.split('/').filter(Boolean).pop() ?? 'Folder'
const folderTitle = folderSegment
  .replace(/[-_]+/g, ' ')
  .replace(/\b\w/g, char => char.toUpperCase())
</script>

<template>
  <article v-if="page">
    <h1>{{ page.title }}</h1>
    <ContentRenderer :value="page" />
  </article>
  <article v-else-if="children?.length">
    <h1>{{ folderTitle }}</h1>
    <ul>
      <li v-for="child in children" :key="child.path">
        <NuxtLink :to="child.path">{{ child.title || child.path }}</NuxtLink>
      </li>
    </ul>
  </article>
</template>
