<script setup lang="ts">
withDefaults(
  defineProps<{
    image?: string
    caption?: string
    layout?: 'centered' | 'wide'
  }>(),
  { image: '', caption: '', layout: 'centered' },
)
</script>

<template>
  <figure class="my-6" :class="layout === 'wide' ? 'w-full' : 'mx-auto max-w-xl'">
    <img
      v-if="image"
      :src="image"
      :alt="caption || ''"
      class="w-auto max-w-full rounded-lg border border-default"
    >
    <figcaption v-if="caption" class="mt-2 text-xs text-muted">
      {{ caption }}
    </figcaption>
  </figure>
</template>
