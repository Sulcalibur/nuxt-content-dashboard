<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { parseDocument } from 'yaml'
import type { EditorLayout, ResolvedPageType } from '../utils/page-types'
import type { PaletteComponent } from '../utils/palette'
import { isImageUrl } from '../utils/assets'

/**
 * Kirby-inspired adaptive Studio view: renders the active document using its
 * page type's layout preset (`editorial`, `media`, or `form`) while reading
 * and writing the exact same Markdown or JSON content string.
 */
const props = defineProps<{
  content: string
  path: string
  layout: EditorLayout
  pageType: ResolvedPageType | null
  components: PaletteComponent[]
  componentsScoped?: boolean
  documents?: string[]
  frontmatterKeys?: string[]
  collection?: string | null
  schema?: Record<string, string>
  fmVersion: number
  loading?: boolean
}>()

const emit = defineEmits<{
  'update:content': [value: string]
  'pick-media': [set: (url: string, name: string) => void]
  'media-settings-saved': [defaultDestination: string]
  insert: [payload: { text: string; caret: number }]
  'open-layout': []
  save: []
  paste: [event: ClipboardEvent]
  keydown: [event: KeyboardEvent]
}>()

const inspectorTab = ref<'fields' | 'blocks'>('fields')
const galleryRef = ref<{ selectByName: (name: string) => void } | null>(null)

type EditorWidth = 'standard' | 'wide' | 'full'

const EDITOR_WIDTH_KEY = 'nuxt-content-dashboard:editor-width'
const LEGACY_EDITOR_WIDE_KEY = 'nuxt-content-dashboard:editor-wide'
const editorWidth = ref<EditorWidth>('standard')

const widthOptions: Array<{
  id: EditorWidth
  label: string
  icon: string
  hint: string
}> = [
  { id: 'standard', label: 'Standard', icon: 'i-lucide-panel-right', hint: 'Standard width (show sidebar)' },
  { id: 'wide', label: 'Wide', icon: 'i-lucide-move-horizontal', hint: 'Wide editor (centered, hide sidebar)' },
  { id: 'full', label: 'Full', icon: 'i-lucide-maximize-2', hint: 'Full width (hide sidebar)' },
]

const showInspector = computed(() => editorWidth.value === 'standard')
const editorContainerClass = computed(() =>
  editorWidth.value === 'full'
    ? 'max-w-none'
    : editorWidth.value === 'wide'
      ? 'max-w-5xl'
      : 'max-w-3xl',
)

onMounted(() => {
  if (import.meta.client) {
    try {
      const saved = localStorage.getItem(EDITOR_WIDTH_KEY)
      if (saved === 'standard' || saved === 'wide' || saved === 'full') {
        editorWidth.value = saved
      } else if (localStorage.getItem(LEGACY_EDITOR_WIDE_KEY) === '1') {
        editorWidth.value = 'full'
      }
    } catch {
      editorWidth.value = 'standard'
    }
  }
})

function setEditorWidth(width: EditorWidth) {
  editorWidth.value = width
  if (import.meta.client) {
    try {
      localStorage.setItem(EDITOR_WIDTH_KEY, width)
    } catch {
      // Ignore storage failures in private browsing.
    }
  }
}

function shortComponentLabel(entry: PaletteComponent): string {
  const stripped = entry.label.replace(/^Content(?=[A-Z\s])/, '').trim()
  return stripped ? stripped.replace(/([a-z])([A-Z])/g, '$1 $2') : entry.label
}

function componentChipIcon(entry: PaletteComponent): string {
  const text = `${entry.name} ${entry.label}`.toLowerCase()
  if (/button|cta|action/.test(text)) return 'i-lucide-mouse-pointer-click'
  if (/callout|alert|note|tip|warn/.test(text)) return 'i-lucide-message-square-warning'
  if (/quote|testimonial/.test(text)) return 'i-lucide-quote'
  if (/image|gallery|photo|media|figure/.test(text)) return 'i-lucide-images'
  return 'i-lucide-box'
}

function quickSelectComponent(name: string) {
  editorWidth.value = 'standard'
  inspectorTab.value = 'blocks'
  void nextTick(() => galleryRef.value?.selectByName(name))
}

const isJson = computed(() => /\.json$/i.test(props.path))

function splitFrontmatter(source: string): { data: string | null, body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source)
  if (!match) return { data: null, body: source }
  return { data: match[1] ?? '', body: source.slice(match[0].length) }
}

function joinFrontmatter(data: string | null, body: string): string {
  if (data === null) return body
  const cleanBody = body.startsWith('\n') ? body.slice(1) : body
  return data ? `---\n${data}\n---\n\n${cleanBody}` : `---\n---\n\n${cleanBody}`
}

const parts = computed(() => splitFrontmatter(props.content))

function readFrontmatterKey(key: string): string {
  if (isJson.value || parts.value.data === null) return ''
  try {
    const doc = parseDocument(parts.value.data)
    const value = doc.get(key)
    return value === null || value === undefined ? '' : String(value)
  } catch {
    return ''
  }
}

function writeFrontmatterKey(key: string, value: string) {
  if (isJson.value) return
  const doc = parseDocument(parts.value.data ?? '')
  if (value === '') doc.deleteIn([key])
  else doc.setIn([key], value)
  const yaml = doc.toString({ lineWidth: 0 }).trimEnd()
  emit('update:content', joinFrontmatter(yaml, parts.value.body))
}

const title = computed({
  get: () => readFrontmatterKey('title'),
  set: (value: string) => writeFrontmatterKey('title', value),
})

const description = computed(() => readFrontmatterKey('description'))
const cover = computed(() => readFrontmatterKey('cover') || readFrontmatterKey('image'))

const body = computed({
  get: () => parts.value.body.replace(/^\n/, ''),
  set: (value: string) => {
    emit('update:content', joinFrontmatter(parts.value.data, value))
  },
})

/** Wraps the current selection in the body textarea with Markdown syntax. */
function wrapSelection(prefix: string, suffix: string, fallback: string) {
  const textarea = document.getElementById('document-content') as HTMLTextAreaElement | null
  const current = body.value
  const start = textarea?.selectionStart ?? current.length
  const end = textarea?.selectionEnd ?? current.length
  const selected = current.slice(start, end) || fallback
  const next = `${current.slice(0, start)}${prefix}${selected}${suffix}${current.slice(end)}`
  body.value = next
  const selStart = start + prefix.length
  const selEnd = selStart + selected.length
  nextTick(() => {
    if (!textarea) return
    textarea.focus()
    textarea.setSelectionRange(selStart, selEnd)
  })
}

/** Prefixes the current line in the body textarea (for headings / blockquotes). */
function prefixLine(prefix: string) {
  const textarea = document.getElementById('document-content') as HTMLTextAreaElement | null
  const current = body.value
  const start = textarea?.selectionStart ?? current.length
  const lineStart = current.lastIndexOf('\n', Math.max(0, start - 1)) + 1
  const next = `${current.slice(0, lineStart)}${prefix}${current.slice(lineStart)}`
  body.value = next
  const caret = start + prefix.length
  nextTick(() => {
    if (!textarea) return
    textarea.focus()
    textarea.setSelectionRange(caret, caret)
  })
}

function insertImageFromLibrary() {
  emit('pick-media', (url: string, name: string) => {
    wrapSelection(`![${name}](`, ')', url)
  })
}

function onEditorKeydown(event: KeyboardEvent) {
  emit('keydown', event)
  if (event.defaultPrevented) return
  const mod = event.metaKey || event.ctrlKey
  if (!mod) return
  const key = event.key.toLowerCase()
  if (key === 's') {
    event.preventDefault()
    emit('save')
  } else if (key === 'b') {
    event.preventDefault()
    wrapSelection('**', '**', 'bold text')
  } else if (key === 'i') {
    event.preventDefault()
    wrapSelection('*', '*', 'italic text')
  } else if (key === 'e') {
    event.preventDefault()
    wrapSelection('`', '`', 'code')
  } else if (key === 'l' && event.shiftKey) {
    event.preventDefault()
    wrapSelection('[', '](https://)', 'link text')
  }
}

/** Primary media field key for the `media` layout preset. */
const primaryMediaKey = computed(() => {
  const fields = props.pageType?.fields ?? {}
  if (fields.image?.type === 'media') return 'image'
  if (fields.cover?.type === 'media') return 'cover'
  const firstMedia = Object.values(fields).find((field) => field.type === 'media')
  return firstMedia?.key ?? 'image'
})

const primaryMediaUrl = computed(() => readFrontmatterKey(primaryMediaKey.value).trim())

function pickPrimaryMedia() {
  emit('pick-media', (url: string) => writeFrontmatterKey(primaryMediaKey.value, url))
}

/** Effective layout: JSON files always render as a structured form in Studio. */
const effectiveLayout = computed<'editorial' | 'media' | 'form'>(() => {
  if (isJson.value || props.layout === 'form') return 'form'
  if (props.layout === 'media') return 'media'
  return 'editorial'
})

const sidebarExcludeKeys = computed(() => {
  if (effectiveLayout.value === 'media') return ['title', primaryMediaKey.value]
  return ['title']
})
</script>

<template>
  <!-- Structured form layout (Kirby tabs; works for both JSON and Markdown) -->
  <div v-if="effectiveLayout === 'form'" class="min-h-0 flex-1 overflow-auto">
    <AdminFrontmatterEditor
      :key="`${path}-${fmVersion}`"
      :content="content"
      :path="path"
      :collection="collection ?? null"
      :schema="schema ?? {}"
      :fields="pageType?.fields"
      :layout="pageType?.layout"
      :show-media-storage="pageType?.sidebar === 'overview'"
      tabs-mode
      @update:content="(value: string) => emit('update:content', value)"
      @pick-media="(set: (url: string, name: string) => void) => emit('pick-media', set)"
      @media-settings-saved="(dest: string) => emit('media-settings-saved', dest)"
    />
    <div v-if="!isJson" class="mx-auto max-w-3xl border-t border-default px-6 pt-5 pb-10">
      <p class="mb-2 text-xs font-medium text-muted">Markdown body</p>
      <UTextarea
        id="document-content"
        v-model="body"
        :rows="10"
        :disabled="loading"
        placeholder="Write Markdown body content…"
        class="w-full"
        :ui="{ base: 'font-mono text-[13px] leading-7' }"
        spellcheck="false"
        @paste="emit('paste', $event)"
        @keydown.ctrl.s.prevent="emit('save')"
        @keydown.meta.s.prevent="emit('save')"
      />
    </div>
  </div>

  <!-- Media-first layout (Visual hero + details inspector) -->
  <div v-else-if="effectiveLayout === 'media'" class="flex min-h-0 flex-1 flex-col lg:flex-row">
    <div class="min-h-0 flex-1 overflow-auto p-6 lg:p-8">
      <div class="mx-auto max-w-2xl space-y-6">
        <div class="overflow-hidden rounded-xl border border-default bg-elevated/40">
          <div v-if="primaryMediaUrl && isImageUrl(primaryMediaUrl)" class="relative flex max-h-[52dvh] items-center justify-center bg-elevated/60">
            <img :src="primaryMediaUrl" :alt="title || path" class="max-h-[52dvh] w-full object-contain">
          </div>
          <div v-else class="flex aspect-[16/10] flex-col items-center justify-center gap-2 p-8 text-center">
            <UIcon name="i-lucide-image" class="size-10 text-dimmed" aria-hidden="true" />
            <p class="text-sm font-medium text-highlighted">No image selected</p>
            <p class="text-xs text-muted">Choose an image from the media library or paste a URL below.</p>
          </div>
          <div class="flex items-center gap-2 border-t border-default bg-default px-3 py-2">
            <UFieldGroup class="w-full">
              <UInput
                :model-value="primaryMediaUrl"
                placeholder="/uploads/photo.jpg"
                size="sm"
                class="w-full"
                aria-label="Primary image URL"
                @update:model-value="(value: string | number) => writeFrontmatterKey(primaryMediaKey, String(value))"
              />
              <UButton
                icon="i-lucide-image"
                label="Choose"
                size="sm"
                color="neutral"
                variant="outline"
                @click="pickPrimaryMedia"
              />
            </UFieldGroup>
          </div>
        </div>

        <div class="space-y-3">
          <input
            v-model="title"
            type="text"
            placeholder="Untitled photo…"
            aria-label="Document title"
            class="w-full border-0 bg-transparent text-2xl font-semibold tracking-tight text-highlighted outline-none placeholder:text-dimmed"
          >
          <UTextarea
            id="document-content"
            v-model="body"
            variant="none"
            :rows="6"
            :disabled="loading"
            placeholder="Add optional notes or story in Markdown…"
            class="w-full"
            :ui="{ base: 'resize-none px-0 py-1 text-sm leading-7 text-default' }"
            @paste="emit('paste', $event)"
            @keydown="emit('keydown', $event)"
            @keydown.ctrl.s.prevent="emit('save')"
            @keydown.meta.s.prevent="emit('save')"
          />
        </div>
      </div>
    </div>

    <aside class="flex w-full shrink-0 flex-col border-t border-default bg-elevated/25 lg:w-84 lg:border-t-0 lg:border-l xl:w-96">
      <div class="flex items-center gap-1 border-b border-default px-3 py-1.5">
        <UButton
          icon="i-lucide-list-tree"
          label="Fields"
          size="xs"
          :color="inspectorTab === 'fields' ? 'primary' : 'neutral'"
          :variant="inspectorTab === 'fields' ? 'soft' : 'ghost'"
          :aria-pressed="inspectorTab === 'fields'"
          @click="inspectorTab = 'fields'"
        />
        <UButton
          icon="i-lucide-blocks"
          label="Blocks"
          size="xs"
          :color="inspectorTab === 'blocks' ? 'primary' : 'neutral'"
          :variant="inspectorTab === 'blocks' ? 'soft' : 'ghost'"
          :aria-pressed="inspectorTab === 'blocks'"
          @click="inspectorTab = 'blocks'"
        />
      </div>
      <div class="min-h-0 flex-1 overflow-auto">
        <AdminFrontmatterEditor
          v-if="inspectorTab === 'fields'"
          :key="`${path}-${fmVersion}`"
          :content="content"
          :path="path"
          :collection="collection ?? null"
          :schema="schema ?? {}"
          :fields="pageType?.fields"
          :layout="pageType?.layout"
          :exclude-keys="sidebarExcludeKeys"
          compact
          @update:content="(value: string) => emit('update:content', value)"
          @pick-media="(set: (url: string, name: string) => void) => emit('pick-media', set)"
        />
        <AdminComponentGallery
          v-else
          ref="galleryRef"
          :components="components"
          :documents="documents"
          :frontmatter-keys="frontmatterKeys"
          :page-type-label="pageType?.label"
          :scoped="componentsScoped"
          @insert="(payload) => emit('insert', payload)"
          @pick-image="(set) => emit('pick-media', set)"
          @open-layout="emit('open-layout')"
        />
      </div>
    </aside>
  </div>

  <!-- Editorial layout (Kirby 2/3 writing canvas + 1/3 metadata sidebar) -->
  <div v-else class="flex min-h-0 flex-1 flex-col lg:flex-row">
    <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
      <div :class="['mx-auto flex w-full flex-1 flex-col px-6 py-7 lg:px-10', editorContainerClass]">
        <div class="mb-3 flex items-center gap-2">
          <input
            v-model="title"
            type="text"
            placeholder="Untitled document…"
            aria-label="Document title"
            class="min-w-0 flex-1 border-0 bg-transparent text-2xl font-semibold tracking-tight text-highlighted outline-none placeholder:text-dimmed"
          >
          <UFieldGroup size="xs" role="group" aria-label="Editor width" class="shrink-0">
            <UTooltip v-for="option in widthOptions" :key="option.id" :text="option.hint">
              <UButton
                :icon="option.icon"
                :label="option.label"
                size="xs"
                :color="editorWidth === option.id ? 'primary' : 'neutral'"
                :variant="editorWidth === option.id ? 'soft' : 'ghost'"
                class="whitespace-nowrap"
                :aria-label="option.hint"
                :aria-pressed="editorWidth === option.id"
                @click="setEditorWidth(option.id)"
              />
            </UTooltip>
          </UFieldGroup>
        </div>
        <div class="mb-3 flex flex-wrap items-center gap-0.5 border-y border-default py-1.5">
          <UTooltip text="Heading 2">
            <UButton icon="i-lucide-heading-2" size="xs" color="neutral" variant="ghost" aria-label="Heading 2" @click="prefixLine('## ')" />
          </UTooltip>
          <UTooltip text="Heading 3">
            <UButton icon="i-lucide-heading-3" size="xs" color="neutral" variant="ghost" aria-label="Heading 3" @click="prefixLine('### ')" />
          </UTooltip>
          <USeparator orientation="vertical" class="mx-1 h-4" />
          <UTooltip text="Bold (⌘B)">
            <UButton icon="i-lucide-bold" size="xs" color="neutral" variant="ghost" aria-label="Bold" @click="wrapSelection('**', '**', 'bold text')" />
          </UTooltip>
          <UTooltip text="Italic (⌘I)">
            <UButton icon="i-lucide-italic" size="xs" color="neutral" variant="ghost" aria-label="Italic" @click="wrapSelection('*', '*', 'italic text')" />
          </UTooltip>
          <UTooltip text="Inline code (⌘E)">
            <UButton icon="i-lucide-code" size="xs" color="neutral" variant="ghost" aria-label="Inline code" @click="wrapSelection('`', '`', 'code')" />
          </UTooltip>
          <USeparator orientation="vertical" class="mx-1 h-4" />
          <UTooltip text="Link (⌘⇧L)">
            <UButton icon="i-lucide-link" size="xs" color="neutral" variant="ghost" aria-label="Link" @click="wrapSelection('[', '](https://)', 'link text')" />
          </UTooltip>
          <UTooltip text="Blockquote">
            <UButton icon="i-lucide-quote" size="xs" color="neutral" variant="ghost" aria-label="Blockquote" @click="prefixLine('> ')" />
          </UTooltip>
          <UTooltip text="Insert image">
            <UButton icon="i-lucide-image-plus" size="xs" color="neutral" variant="ghost" aria-label="Insert image" @click="insertImageFromLibrary" />
          </UTooltip>
          <template v-if="components.length">
            <USeparator orientation="vertical" class="mx-1 h-4" />
            <UTooltip
              v-for="entry in components.slice(0, 6)"
              :key="entry.name"
              :text="`Insert ::${entry.name}`"
            >
              <UButton
                :icon="componentChipIcon(entry)"
                :label="shortComponentLabel(entry)"
                size="xs"
                color="neutral"
                variant="soft"
                @click="quickSelectComponent(entry.name)"
              />
            </UTooltip>
          </template>
        </div>
        <label for="document-content" class="sr-only">Body of {{ path }}</label>
        <UTextarea
          id="document-content"
          v-model="body"
          variant="none"
          :rows="20"
          :disabled="loading"
          placeholder="Write your Markdown here… Type // to quick-add a Nuxt component or block."
          class="w-full flex-1"
          :ui="{ base: 'h-full min-h-80 resize-none py-1 pr-3 pl-0 font-mono text-[13.5px] leading-7' }"
          spellcheck="false"
          @paste="emit('paste', $event)"
          @keydown="onEditorKeydown"
        />
      </div>
    </div>

    <aside v-if="showInspector" class="flex w-full shrink-0 flex-col border-t border-default bg-elevated/25 lg:w-80 lg:border-t-0 lg:border-l xl:w-96">
      <div class="flex items-center gap-1 border-b border-default px-3 py-1.5">
        <UButton
          icon="i-lucide-list-tree"
          label="Fields"
          size="xs"
          :color="inspectorTab === 'fields' ? 'primary' : 'neutral'"
          :variant="inspectorTab === 'fields' ? 'soft' : 'ghost'"
          :aria-pressed="inspectorTab === 'fields'"
          @click="inspectorTab = 'fields'"
        />
        <UButton
          icon="i-lucide-blocks"
          label="Blocks"
          size="xs"
          :color="inspectorTab === 'blocks' ? 'primary' : 'neutral'"
          :variant="inspectorTab === 'blocks' ? 'soft' : 'ghost'"
          :aria-pressed="inspectorTab === 'blocks'"
          @click="inspectorTab = 'blocks'"
        />
      </div>
      <div class="min-h-0 flex-1 overflow-auto">
        <template v-if="inspectorTab === 'fields'">
          <AdminFrontmatterEditor
            :key="`${path}-${fmVersion}`"
            :content="content"
            :path="path"
            :collection="collection ?? null"
            :schema="schema ?? {}"
            :fields="pageType?.fields"
            :layout="pageType?.layout"
            :exclude-keys="sidebarExcludeKeys"
            compact
            @update:content="(value: string) => emit('update:content', value)"
            @pick-media="(set: (url: string, name: string) => void) => emit('pick-media', set)"
          />
          <AdminSeoPreview
            :path="path"
            :title="title"
            :description="description"
            :cover="cover"
          />
        </template>
        <AdminComponentGallery
          v-else
          ref="galleryRef"
          :components="components"
          :documents="documents"
          :frontmatter-keys="frontmatterKeys"
          :page-type-label="pageType?.label"
          :scoped="componentsScoped"
          @insert="(payload) => emit('insert', payload)"
          @pick-image="(set) => emit('pick-media', set)"
          @open-layout="emit('open-layout')"
        />
      </div>
    </aside>
  </div>
</template>
