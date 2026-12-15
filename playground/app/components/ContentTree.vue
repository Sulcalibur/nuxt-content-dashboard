<script setup lang="ts">
interface NavItem {
  title: string
  path: string
  children?: NavItem[]
}

const props = defineProps<{
  items: NavItem[]
  depth?: number
}>()

const depth = computed(() => props.depth ?? 0)

/**
 * Children to render. Nuxt Content lists an index document both as the folder
 * entry and as its own child with the same path; that duplicate is dropped.
 */
function childrenOf(item: NavItem): NavItem[] {
  return (item.children ?? []).filter((child) => child.path !== item.path)
}
</script>

<template>
  <ul class="tree" :class="depth > 0 ? 'tree--nested' : undefined">
    <li v-for="item in props.items" :key="item.path" class="tree__item">
      <NuxtLink :to="item.path" class="side-link" :class="depth > 0 ? 'side-link--child' : undefined">
        {{ item.title }}
      </NuxtLink>
      <ContentTree v-if="childrenOf(item).length" :items="childrenOf(item)" :depth="depth + 1" />
    </li>
  </ul>
</template>
