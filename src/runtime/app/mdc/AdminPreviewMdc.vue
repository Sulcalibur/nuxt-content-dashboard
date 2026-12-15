<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import type { MDCRoot } from '@nuxtjs/mdc'

/**
 * Preview for apps with `@nuxt/content`: the unsaved document is parsed with
 * the same MDC parser the site uses and rendered by the host's
 * `ContentRenderer`, so its components, prose components and CSS apply.
 */
const props = defineProps<{
  /** The whole document, frontmatter included. */
  content: string
  mode: 'formatted' | 'site'
  /** Class of the element that wraps the site-style preview. */
  wrapperClass: string
}>()

const parsed = ref<{ data: Record<string, unknown>; body: MDCRoot } | null>(null)
const error = ref('')
/** Only the newest parse may update the preview. */
let latest = 0

watch(
  () => props.content,
  async (content) => {
    const token = ++latest
    try {
      // Highlighting needs Shiki in the browser; code blocks stay plain.
      const result = await parseMarkdown(content, { highlight: false })
      if (token !== latest) return
      parsed.value = { data: result.data ?? {}, body: result.body }
      error.value = ''
    } catch (cause) {
      if (token !== latest) return
      parsed.value = null
      error.value = (cause as Error).message
    }
  },
  { immediate: true },
)

/** Frontmatter becomes the document data, so `{{ $doc.x }}` resolves. */
const value = computed(() =>
  parsed.value ? { ...parsed.value.data, body: parsed.value.body } : null,
)
</script>

<template>
  <div class="h-full overflow-auto">
    <UAlert
      v-if="error"
      color="error"
      variant="soft"
      icon="i-lucide-triangle-alert"
      title="The document could not be parsed"
      :description="error"
      class="m-4"
    />
    <template v-else-if="value">
      <AdminPreviewNeutral v-if="mode === 'formatted'">
        <ContentRenderer :value="value" :prose="false" />
      </AdminPreviewNeutral>
      <article v-else :class="[wrapperClass, 'p-6']">
        <ContentRenderer :value="value" />
      </article>
    </template>
  </div>
</template>
