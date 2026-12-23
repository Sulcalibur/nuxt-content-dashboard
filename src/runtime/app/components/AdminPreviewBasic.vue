<script setup lang="ts">
/* eslint-disable vue/no-v-html -- the fallback renders marked output, which the Markdown parser escapes */
import { computed, onMounted, ref } from 'vue'
import { marked } from 'marked'

/**
 * Preview for apps without `@nuxt/content`: plain Markdown, no MDC, no Vue
 * components. "Formatted" is neutral HTML; "Site style" is the site's own
 * stylesheets inlined into a sandboxed iframe. Registered under the
 * `AdminPreviewMdc` name when the host has no Nuxt Content.
 */
defineOptions({ inheritAttrs: false })

const props = defineProps<{
  /** The whole document, frontmatter included. */
  content: string
  mode: 'formatted' | 'site'
}>()

/** Frontmatter is metadata, not content, and this renderer has no parser for it. */
const body = computed(() =>
  props.content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, ''),
)
const html = computed(() => marked.parse(body.value, { async: false }) as string)

const siteCss = ref('')

/**
 * The app's stylesheets, read once, so the iframe renders with the site's own
 * styling. Cross-origin sheets (browser extensions) cannot be read and are
 * skipped.
 */
onMounted(() => {
  const chunks: string[] = []
  for (const sheet of document.styleSheets) {
    if (sheet.disabled) continue
    try {
      chunks.push([...sheet.cssRules].map((rule) => rule.cssText).join('\n'))
    } catch {
      // A cross-origin stylesheet: not part of this site.
    }
  }
  siteCss.value = chunks.join('\n')
})

const srcdoc = computed(() => {
  const origin = import.meta.client ? location.origin : ''
  return `<!doctype html><html><head><meta charset="utf-8"><base href="${origin}/"><style>${siteCss.value}
    body{margin:0;padding:32px 24px;background:var(--paper,Canvas);color:var(--ink,CanvasText)}
    .preview-wrap{max-width:76ch;margin:0 auto}
  </style></head><body><article class="prose preview-wrap">${html.value}</article></body></html>`
})
</script>

<template>
  <AdminPreviewNeutral v-if="mode === 'formatted'">
    <div v-html="html" />
  </AdminPreviewNeutral>
  <iframe
    v-else
    sandbox=""
    class="h-full w-full border-0"
    title="Styled draft preview"
    :srcdoc="srcdoc"
  />
</template>
