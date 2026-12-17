<script setup lang="ts">
withDefaults(
  defineProps<{
    author?: string
    source?: string
  }>(),
  { author: '', source: '' },
)
</script>

<template>
  <figure class="my-6 border-s-2 border-primary pl-4">
    <blockquote class="text-base italic text-highlighted">
      <slot />
    </blockquote>
    <figcaption v-if="author || source" class="mt-2 font-mono text-xs text-muted">
      <span v-if="author">— {{ author }}</span>
      <span v-if="source" class="ml-1 text-dimmed">({{ source }})</span>
    </figcaption>
  </figure>
</template>
