<script setup lang="ts">
withDefaults(
  defineProps<{
    label?: string
    to?: string
    color?: 'primary' | 'neutral' | 'secondary' | 'success' | 'warning' | 'error'
    variant?: 'solid' | 'outline' | 'soft' | 'subtle' | 'ghost'
    size?: 'sm' | 'md' | 'lg'
    icon?: string
    target?: '_self' | '_blank'
  }>(),
  {
    label: 'Learn more',
    to: '/',
    color: 'primary',
    variant: 'solid',
    size: 'md',
    icon: '',
    target: '_self',
  },
)
</script>

<template>
  <div class="my-4">
    <UButton
      :label="label"
      :to="to || undefined"
      :color="color"
      :variant="variant"
      :size="size"
      :icon="icon || undefined"
      :target="target === '_blank' ? '_blank' : undefined"
    />
  </div>
</template>
