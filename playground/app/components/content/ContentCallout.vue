<script setup lang="ts">
withDefaults(
  defineProps<{
    title?: string
    type?: 'info' | 'warning' | 'tip'
  }>(),
  { type: 'info', title: '' },
)

const tones = {
  info: 'border-sky-500',
  warning: 'border-amber-500',
  tip: 'border-emerald-500',
} as const
</script>

<template>
  <aside class="my-6 rounded-r-md border-s-4 bg-elevated/60 px-4 py-3" :class="tones[type]">
    <p v-if="title" class="mb-1 font-semibold text-highlighted">{{ title }}</p>
    <div class="text-default"><slot /></div>
  </aside>
</template>
