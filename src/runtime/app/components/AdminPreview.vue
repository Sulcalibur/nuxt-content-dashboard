<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRuntimeConfig } from '#imports'

/**
 * The preview pane: the unsaved document rendered three ways. "Formatted" is
 * neutral Markdown, "Site style" uses the host's components and CSS, and
 * "Live page" is the saved page in an iframe.
 */
const props = defineProps<{
  /** The whole document, frontmatter included. */
  content: string
  /** Path of the document inside the content directory. */
  path: string
}>()

const { preview } = useRuntimeConfig().public.contentDashboard

type PreviewMode = 'formatted' | 'site' | 'page'

const MODE_KEY = 'nuxt-content-dashboard:preview-mode'
const mode = ref<PreviewMode>('site')

onMounted(() => {
  const stored = window.localStorage.getItem(MODE_KEY)
  if (stored === 'formatted' || stored === 'site' || stored === 'page') {
    mode.value = stored
  }
})

function setMode(value: PreviewMode) {
  mode.value = value
  window.localStorage.setItem(MODE_KEY, value)
}

const isMarkdown = computed(() => /\.(?:md|mdx)$/i.test(props.path))

// A data file has no Markdown body to render.
watch(
  isMarkdown,
  (value) => {
    if (!value) mode.value = 'page'
  },
  { immediate: true },
)

/** The public route a document is served at: `blog/post.md` → `/blog/post`. */
const pageSrc = computed(() => {
  const route = `/${props.path.replace(/\.(?:md|mdx|json|yml|yaml)$/i, '')}`.replace(
    /\/index$/,
    '',
  )
  return route || '/'
})

const modes = computed(() => [
  { value: 'formatted' as const, label: 'Formatted', icon: 'i-lucide-file-text', disabled: !isMarkdown.value },
  { value: 'site' as const, label: 'Site style', icon: 'i-lucide-brush', disabled: !isMarkdown.value },
  { value: 'page' as const, label: 'Live page', icon: 'i-lucide-external-link', disabled: false },
])

/** What the Markdown renderers take; never `page`. */
const renderMode = computed<'formatted' | 'site'>(() =>
  mode.value === 'formatted' ? 'formatted' : 'site',
)
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="flex min-h-10 items-center justify-between gap-2 border-b border-default px-3 py-1.5">
      <div class="flex shrink-0 items-center gap-1">
        <UButton
          v-for="item of modes"
          :key="item.value"
          :icon="item.icon"
          :label="item.label"
          size="xs"
          :disabled="item.disabled"
          :color="mode === item.value ? 'primary' : 'neutral'"
          :variant="mode === item.value ? 'soft' : 'ghost'"
          :aria-pressed="mode === item.value"
          @click="setMode(item.value)"
        />
      </div>
      <div class="flex min-w-0 items-center gap-1.5 font-mono text-[11px] text-dimmed">
        <span class="hidden truncate xl:inline">
          {{ mode === 'page' ? pageSrc : 'Live preview' }}
        </span>
        <UTooltip :text="`Open ${pageSrc} in a new tab`">
          <UButton
            :to="pageSrc"
            target="_blank"
            icon="i-lucide-arrow-up-right"
            color="neutral"
            variant="ghost"
            size="xs"
            class="shrink-0"
            aria-label="Open the page in a new tab"
          />
        </UTooltip>
      </div>
    </div>

    <div class="min-h-0 flex-1">
      <iframe
        v-if="mode === 'page'"
        class="h-full w-full border-0"
        title="Live page preview"
        :src="pageSrc"
      />
      <!-- The module registers the MDC renderer under this name, or the plain
           Markdown fallback when the host has no @nuxt/content. -->
      <AdminPreviewMdc
        v-else
        :content="content"
        :mode="renderMode"
        :wrapper-class="preview.wrapperClass"
      />
    </div>
  </div>
</template>
