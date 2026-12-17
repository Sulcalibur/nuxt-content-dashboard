<script setup lang="ts">
import { computed, ref } from 'vue'
import { isImageUrl } from '../utils/assets'

/**
 * Compact, collapsible Search & Social (Open Graph) preview for the Editorial
 * sidebar, driven directly from the document's title, description, and cover.
 */
const props = defineProps<{
  path: string
  title: string
  description: string
  cover: string
}>()

const open = ref(false)

const routePath = computed(() => {
  const clean = `/${props.path.replace(/\.(?:md|mdx|json|ya?ml)$/i, '')}`.replace(/\/index$/, '')
  return clean || '/'
})

const host = computed(() => (import.meta.client ? window.location.host : 'example.com'))

const titleLength = computed(() => props.title.trim().length)
const descLength = computed(() => props.description.trim().length)
</script>

<template>
  <div class="border-t border-default px-4 py-3">
    <UCollapsible v-model:open="open">
      <button
        type="button"
        class="flex w-full cursor-pointer items-center justify-between gap-2 py-1 text-left font-mono text-[10px] tracking-wider text-dimmed uppercase transition-colors hover:text-muted"
      >
        <span class="flex items-center gap-1.5">
          <UIcon name="i-lucide-globe" class="size-3" aria-hidden="true" />
          SEO &amp; Social preview
        </span>
        <UIcon
          name="i-lucide-chevron-right"
          class="size-3 transition-transform duration-200"
          :class="open ? 'rotate-90' : ''"
          aria-hidden="true"
        />
      </button>

      <template #content>
        <div class="mt-3 space-y-3">
          <!-- Google snippet -->
          <div class="space-y-1 rounded-lg border border-default bg-default p-3">
            <p class="truncate font-mono text-[10px] text-dimmed">{{ host }}{{ routePath }}</p>
            <p class="line-clamp-1 text-sm font-medium text-primary">
              {{ title.trim() || 'Untitled page' }}
            </p>
            <p class="line-clamp-2 text-xs text-muted">
              {{ description.trim() || 'Add a description to control how this page appears in search results.' }}
            </p>
            <div class="flex items-center gap-3 pt-1 font-mono text-[10px]">
              <span :class="titleLength > 60 ? 'text-warning' : 'text-dimmed'">
                Title {{ titleLength }}/60
              </span>
              <span :class="descLength > 160 ? 'text-warning' : 'text-dimmed'">
                Desc {{ descLength }}/160
              </span>
            </div>
          </div>

          <!-- Open Graph card -->
          <div class="overflow-hidden rounded-lg border border-default bg-default">
            <div v-if="cover && isImageUrl(cover)" class="aspect-[1200/630] w-full overflow-hidden bg-elevated">
              <img :src="cover" alt="" class="size-full object-cover">
            </div>
            <div class="space-y-0.5 p-2.5">
              <p class="truncate font-mono text-[10px] text-dimmed uppercase">{{ host }}</p>
              <p class="line-clamp-1 text-xs font-medium text-highlighted">
                {{ title.trim() || 'Untitled page' }}
              </p>
              <p class="line-clamp-2 text-[11px] text-muted">
                {{ description.trim() || 'Social share preview' }}
              </p>
            </div>
          </div>
        </div>
      </template>
    </UCollapsible>
  </div>
</template>
