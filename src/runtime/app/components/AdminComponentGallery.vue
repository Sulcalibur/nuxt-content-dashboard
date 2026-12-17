<script setup lang="ts">
import { computed, ref } from 'vue'
import type { PaletteComponent } from '../utils/palette'
import type { PaletteValue } from '../utils/mdc'
import { componentBlock } from '../utils/mdc'
import { PALETTE_SNIPPETS, type PaletteSnippet } from '../utils/snippets'
import {
  DRAG_MIME,
  encodeDragPayload,
  type DragPayload,
} from '../utils/drag'
import {
  CURATED_ICONS,
  internalRoutesFromDocuments,
  isIconProp,
  isLinkProp,
  suggestInternalPages,
} from '../utils/component-pickers'

/**
 * Visual Component & Block Gallery for the Studio sidebar: displays the Nuxt
 * content components available for the current page type alongside Markdown
 * blocks. Cards can be clicked (opening an inline prop form when needed) or
 * dragged directly onto the editor canvas.
 */
const props = defineProps<{
  components: PaletteComponent[]
  /** All content document paths, used to offer internal site pages in link props. */
  documents?: string[]
  /** Current document frontmatter field keys, offered as inline `$doc` bindings. */
  frontmatterKeys?: string[]
  /** Label of the active page type, shown in the filter badge when scoped. */
  pageTypeLabel?: string
  /** True when the page type filters components to a subset. */
  scoped?: boolean
}>()

const emit = defineEmits<{
  insert: [payload: { text: string; caret: number }]
  'pick-image': [set: (url: string, name: string) => void]
  'open-layout': []
}>()

const query = ref('')
const selected = ref<PaletteComponent | null>(null)
const values = ref<Record<string, PaletteValue>>({})
const slotValues = ref<Record<string, string>>({})
const pageQuery = ref('')
const iconQuery = ref('')
const openPicker = ref<string | null>(null)
const focusedLinkProp = ref<string | null>(null)
const linkActiveIndex = ref(0)

const needle = computed(() => query.value.trim().toLowerCase())

const internalPages = computed(() => internalRoutesFromDocuments(props.documents ?? []))

const filteredPages = computed(() => {
  const q = pageQuery.value.trim().toLowerCase()
  if (!q) return internalPages.value
  return internalPages.value.filter((page) =>
    `${page.label} ${page.route} ${page.group}`.toLowerCase().includes(q),
  )
})

const filteredIcons = computed(() => {
  const q = iconQuery.value.trim().toLowerCase()
  if (!q) return CURATED_ICONS
  return CURATED_ICONS.filter((item) =>
    `${item.label} ${item.name}`.toLowerCase().includes(q),
  )
})

const previewMarkdown = computed(() =>
  selected.value
    ? componentBlock(selected.value, values.value, slotValues.value).text
    : '',
)

const filteredComponents = computed(() =>
  props.components.filter(
    (entry) =>
      !needle.value ||
      `${entry.name} ${entry.label} ${entry.description ?? ''}`
        .toLowerCase()
        .includes(needle.value),
  ),
)

const filteredSnippets = computed(() =>
  PALETTE_SNIPPETS.filter(
    (snippet) =>
      !needle.value ||
      `${snippet.label} ${snippet.description}`.toLowerCase().includes(needle.value),
  ),
)

const filteredBindings = computed(() => {
  const keys = props.frontmatterKeys ?? []
  if (!needle.value) return keys
  return keys.filter((key) =>
    `${key} $doc.${key} field frontmatter`.toLowerCase().includes(needle.value),
  )
})

function isInlineEntry(entry: PaletteComponent): boolean {
  return !entry.hasDefaultSlot && !entry.slots.length
}

function slotCount(entry: PaletteComponent): number {
  return entry.slots.length + (entry.hasDefaultSlot ? 1 : 0)
}

function componentPrefix(entry: PaletteComponent): string {
  return isInlineEntry(entry) ? ':' : '::'
}

function bindingSnippet(key: string): { text: string; caret: number } {
  const text = `{{ $doc.${key} }}`
  return { text, caret: text.length }
}

const missing = computed(
  () =>
    selected.value?.props.filter((prop) => {
      const value = values.value[prop.name]
      return prop.required && (value === undefined || value === '')
    }) ?? [],
)

function componentIcon(entry: PaletteComponent): string {
  const text = `${entry.name} ${entry.label}`.toLowerCase()
  if (/button|cta|action/.test(text)) return 'i-lucide-mouse-pointer-click'
  if (/callout|alert|note|tip|warn/.test(text)) return 'i-lucide-message-square-warning'
  if (/quote|testimonial/.test(text)) return 'i-lucide-quote'
  if (/image|gallery|photo|media|figure/.test(text)) return 'i-lucide-images'
  if (/video|youtube|embed/.test(text)) return 'i-lucide-play-square'
  if (/card|grid|feature/.test(text)) return 'i-lucide-layout-grid'
  if (/code|terminal/.test(text)) return 'i-lucide-code-2'
  return 'i-lucide-box'
}

function linkSuggestions(propName: string) {
  if (focusedLinkProp.value !== propName || openPicker.value === `page:${propName}`) return []
  return suggestInternalPages(internalPages.value, values.value[propName])
}

function selectSuggestedPage(propName: string, route: string) {
  values.value[propName] = route
  focusedLinkProp.value = null
  linkActiveIndex.value = 0
}

function onLinkKeydown(event: KeyboardEvent, propName: string) {
  const matches = linkSuggestions(propName)
  if (!matches.length) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    linkActiveIndex.value = (linkActiveIndex.value + 1) % matches.length
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    linkActiveIndex.value = (linkActiveIndex.value - 1 + matches.length) % matches.length
  } else if (event.key === 'Enter') {
    const chosen = matches[Math.min(linkActiveIndex.value, matches.length - 1)]
    if (chosen) {
      event.preventDefault()
      selectSuggestedPage(propName, chosen.route)
    }
  } else if (event.key === 'Escape') {
    event.preventDefault()
    focusedLinkProp.value = null
  }
}

function choose(entry: PaletteComponent) {
  if (!entry.props.length && !slotCount(entry)) {
    emit('insert', componentBlock(entry, {}, {}))
    return
  }
  selected.value = entry
  openPicker.value = null
  focusedLinkProp.value = null
  linkActiveIndex.value = 0
  pageQuery.value = ''
  iconQuery.value = ''
  values.value = Object.fromEntries(
    entry.props.map((prop) => [
      prop.name,
      prop.type === 'boolean' ? false : (prop.options?.[0] ?? ''),
    ]),
  )
  slotValues.value = {
    ...(entry.hasDefaultSlot ? { default: '' } : {}),
    ...Object.fromEntries(entry.slots.map((slot) => [slot, ''])),
  }
}

function insertSelected() {
  if (!selected.value) return
  emit('insert', componentBlock(selected.value, values.value, slotValues.value))
  selected.value = null
}

function insertSnippet(snippet: PaletteSnippet) {
  if (snippet.action === 'image') {
    emit('pick-image', (url, name) =>
      emit('insert', { text: `![${name}](${url})\n`, caret: 0 }),
    )
    return
  }
  emit('insert', { text: snippet.text, caret: snippet.caret ?? snippet.text.length })
}

function startDrag(event: DragEvent, payload: DragPayload) {
  const transfer = event.dataTransfer
  if (!transfer) return
  transfer.setData(DRAG_MIME, encodeDragPayload(payload))
  transfer.effectAllowed = 'copy'
}

function dragComponent(event: DragEvent, entry: PaletteComponent) {
  startDrag(
    event,
    entry.props.length || slotCount(entry)
      ? { kind: 'component', name: entry.name }
      : { kind: 'insert', ...componentBlock(entry, {}, {}) },
  )
}

function dragBinding(event: DragEvent, key: string) {
  startDrag(event, { kind: 'insert', ...bindingSnippet(key) })
}

function dragSnippet(event: DragEvent, snippet: PaletteSnippet) {
  startDrag(
    event,
    snippet.action === 'image'
      ? { kind: 'image' }
      : { kind: 'insert', text: snippet.text, caret: snippet.caret ?? snippet.text.length },
  )
}

defineExpose({
  /** Opens the inline form for a component, or inserts it straight away. */
  selectByName(name: string) {
    const entry = props.components.find((item) => item.name === name)
    if (entry) choose(entry)
  },
})
</script>

<template>
  <div class="space-y-4 p-4">
    <!-- Inline prop/slot form when configuring a component -->
    <template v-if="selected">
      <div class="flex items-center gap-1.5">
        <UButton
          icon="i-lucide-arrow-left"
          size="xs"
          color="neutral"
          variant="ghost"
          aria-label="Back to gallery"
          @click="selected = null"
        />
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium text-highlighted">{{ selected.label }}</p>
          <p class="truncate font-mono text-[10px] text-dimmed">{{ componentPrefix(selected) }}{{ selected.name }}</p>
        </div>
      </div>

      <!-- Live component preview -->
      <div class="overflow-hidden rounded-lg border border-default bg-default">
        <div class="flex items-center justify-between border-b border-default bg-elevated/40 px-2.5 py-1">
          <span class="text-xs font-medium text-muted">Live preview</span>
          <span class="font-mono text-[10px] text-dimmed">{{ componentPrefix(selected) }}{{ selected.name }}</span>
        </div>
        <div class="pointer-events-none max-h-48 overflow-auto">
          <AdminPreviewMdc :content="previewMarkdown" mode="site" wrapper-class="!p-3 [&>*]:!my-0" />
        </div>
      </div>

      <form class="space-y-3" @submit.prevent="insertSelected">
        <UFormField
          v-for="prop of selected.props"
          :key="prop.name"
          :label="prop.name"
          :required="prop.required"
        >
          <USelect
            v-if="prop.options"
            v-model="values[prop.name]"
            :items="prop.options"
            class="w-full"
          />
          <USwitch v-else-if="prop.type === 'boolean'" v-model="values[prop.name]" />
          <UFieldGroup v-else-if="prop.type === 'image'" class="w-full">
            <UInput
              v-model="values[prop.name]"
              placeholder="/uploads/photo.jpg"
              class="w-full"
            />
            <UButton
              icon="i-lucide-image"
              color="neutral"
              variant="outline"
              aria-label="Choose from media library"
              @click="emit('pick-image', (url: string) => (values[prop.name] = url))"
            />
          </UFieldGroup>
          <UTextarea
            v-else-if="prop.type === 'json'"
            v-model="values[prop.name]"
            :rows="3"
            placeholder='["one", "two"]'
            class="w-full font-mono text-xs"
          />
          <div v-else-if="isLinkProp(prop.name)" class="relative">
            <UFieldGroup class="w-full">
              <UInput
                v-model="values[prop.name]"
                placeholder="/blog or https://…"
                class="w-full"
                autocomplete="off"
                @focus="focusedLinkProp = prop.name; linkActiveIndex = 0"
                @blur="focusedLinkProp === prop.name && (focusedLinkProp = null)"
                @input="focusedLinkProp = prop.name; linkActiveIndex = 0"
                @keydown="onLinkKeydown($event, prop.name)"
              />
              <UPopover
                :open="openPicker === `page:${prop.name}`"
                :content="{ align: 'end' }"
                @update:open="(isOpen: boolean) => { openPicker = isOpen ? `page:${prop.name}` : null; if (isOpen) { pageQuery = ''; focusedLinkProp = null } }"
              >
                <UTooltip text="Select site page">
                  <UButton
                    icon="i-lucide-file-search"
                    color="neutral"
                    variant="outline"
                    aria-label="Choose an internal page"
                  />
                </UTooltip>
                <template #content>
                  <div class="w-72 space-y-2 p-2">
                    <UInput
                      v-model="pageQuery"
                      icon="i-lucide-search"
                      size="xs"
                      placeholder="Search site pages…"
                      class="w-full"
                      autofocus
                    />
                    <div class="max-h-56 space-y-0.5 overflow-auto">
                      <p v-if="!filteredPages.length" class="px-2 py-3 text-center text-xs text-muted">
                        No pages match “{{ pageQuery }}”.
                      </p>
                      <button
                        v-for="page in filteredPages"
                        :key="page.route"
                        type="button"
                        class="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left hover:bg-elevated"
                        @click="values[prop.name] = page.route; openPicker = null"
                      >
                        <span class="truncate text-xs font-medium text-highlighted">{{ page.label }}</span>
                        <span class="shrink-0 font-mono text-[10px] text-dimmed">{{ page.route }}</span>
                      </button>
                    </div>
                  </div>
                </template>
              </UPopover>
            </UFieldGroup>
            <div
              v-if="linkSuggestions(prop.name).length"
              class="absolute inset-x-0 top-full z-20 mt-1 space-y-0.5 rounded-md border border-default bg-default p-1 shadow-md"
            >
              <button
                v-for="(page, index) in linkSuggestions(prop.name)"
                :key="page.route"
                type="button"
                class="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-elevated"
                :class="index === linkActiveIndex ? 'bg-elevated text-highlighted' : ''"
                @mousedown.prevent="selectSuggestedPage(prop.name, page.route)"
                @mouseenter="linkActiveIndex = index"
              >
                <span class="truncate text-xs font-medium text-highlighted">{{ page.label }}</span>
                <span class="shrink-0 font-mono text-[10px] text-dimmed">{{ page.route }}</span>
              </button>
            </div>
          </div>
          <UFieldGroup v-else-if="isIconProp(prop.name)" class="w-full">
            <UInput
              v-model="values[prop.name]"
              :icon="typeof values[prop.name] === 'string' && values[prop.name] ? String(values[prop.name]) : 'i-lucide-sparkles'"
              placeholder="i-lucide-arrow-right"
              class="w-full font-mono text-xs"
            />
            <UPopover
              :open="openPicker === `icon:${prop.name}`"
              :content="{ align: 'end' }"
              @update:open="(isOpen: boolean) => { openPicker = isOpen ? `icon:${prop.name}` : null; if (isOpen) iconQuery = '' }"
            >
              <UTooltip text="Browse icons">
                <UButton
                  icon="i-lucide-grid-2x2"
                  color="neutral"
                  variant="outline"
                  aria-label="Browse icons"
                />
              </UTooltip>
              <template #content>
                <div class="w-72 space-y-2 p-2">
                  <div class="flex items-center gap-1.5">
                    <UInput
                      v-model="iconQuery"
                      icon="i-lucide-search"
                      size="xs"
                      placeholder="Search icons…"
                      class="w-full"
                      autofocus
                    />
                    <UButton
                      v-if="values[prop.name]"
                      label="Clear"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      @click="values[prop.name] = ''; openPicker = null"
                    />
                  </div>
                  <p v-if="!filteredIcons.length" class="px-2 py-3 text-center text-xs text-muted">
                    No icons match “{{ iconQuery }}”.
                  </p>
                  <div v-else class="grid max-h-52 grid-cols-6 gap-1 overflow-auto">
                    <UTooltip v-for="item in filteredIcons" :key="item.name" :text="item.label">
                      <UButton
                        :icon="item.name"
                        size="sm"
                        square
                        :color="values[prop.name] === item.name ? 'primary' : 'neutral'"
                        :variant="values[prop.name] === item.name ? 'soft' : 'ghost'"
                        :aria-label="item.label"
                        @click="values[prop.name] = item.name; openPicker = null"
                      />
                    </UTooltip>
                  </div>
                </div>
              </template>
            </UPopover>
          </UFieldGroup>
          <UInput
            v-else
            v-model="values[prop.name]"
            :type="prop.type === 'number' ? 'number' : 'text'"
            class="w-full"
          />
        </UFormField>

        <UFormField v-if="selected.hasDefaultSlot" label="Content" hint="Default slot">
          <UTextarea
            v-model="slotValues.default"
            :rows="3"
            placeholder="Markdown content…"
            class="w-full"
          />
        </UFormField>

        <UFormField v-for="slot of selected.slots" :key="slot" :label="`#${slot}`">
          <UTextarea v-model="slotValues[slot]" :rows="2" class="w-full" />
        </UFormField>

        <div class="flex justify-end gap-2 pt-1">
          <UButton label="Cancel" size="sm" color="neutral" variant="ghost" @click="selected = null" />
          <UButton type="submit" icon="i-lucide-plus" label="Insert block" size="sm" :disabled="missing.length > 0" />
        </div>
      </form>
    </template>

    <!-- Visual Component & Block Gallery -->
    <template v-else>
      <div class="space-y-2">
        <UInput
          v-model="query"
          icon="i-lucide-search"
          placeholder="Search components & blocks…"
          size="sm"
          class="w-full"
          aria-label="Search components and blocks"
        />
        <p class="text-[11px] text-muted">
          Click to insert, drag into the editor, or type <span class="rounded bg-elevated px-1 py-0.5 font-mono text-[10px]">//</span> while writing.
        </p>
      </div>

      <!-- Nuxt Content Components -->
      <section class="space-y-2">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-medium text-muted">
            Nuxt components
          </p>
          <button
            v-if="pageTypeLabel"
            type="button"
            class="text-xs whitespace-nowrap text-primary hover:underline"
            @click="emit('open-layout')"
          >
            {{ scoped ? `${pageTypeLabel} (${components.length})` : 'Customize' }}
          </button>
        </div>

        <div v-if="filteredComponents.length" class="space-y-2">
          <button
            v-for="entry in filteredComponents"
            :key="entry.name"
            type="button"
            draggable="true"
            class="group flex w-full cursor-grab items-start gap-2.5 rounded-lg border border-default bg-default p-2.5 text-left transition-colors hover:border-primary/50 hover:bg-elevated/40 active:cursor-grabbing"
            title="Click to insert or drag into the editor"
            @click="choose(entry)"
            @dragstart="dragComponent($event, entry)"
          >
            <span class="grid size-8 shrink-0 place-items-center rounded-md border border-default bg-elevated/60 text-primary">
              <UIcon :name="componentIcon(entry)" class="size-4" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-xs font-medium text-highlighted">{{ entry.label }}</span>
              <span class="block truncate font-mono text-[10px] text-dimmed">{{ componentPrefix(entry) }}{{ entry.name }}</span>
              <span class="mt-1 flex flex-wrap gap-1">
                <span v-if="entry.props.length" class="rounded bg-elevated px-1.5 py-0.5 font-mono text-[9px] text-muted tabular-nums">
                  {{ entry.props.length }} {{ entry.props.length === 1 ? 'prop' : 'props' }}
                </span>
                <span v-if="slotCount(entry)" class="rounded bg-elevated px-1.5 py-0.5 font-mono text-[9px] text-muted tabular-nums">
                  {{ slotCount(entry) }} {{ slotCount(entry) === 1 ? 'slot' : 'slots' }}
                </span>
                <span v-else class="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-muted whitespace-nowrap">
                  inline
                </span>
              </span>
            </span>
            <UIcon name="i-lucide-grip-vertical" class="mt-1 size-3.5 shrink-0 text-dimmed opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
          </button>
        </div>
        <p v-else class="rounded-lg border border-dashed border-default p-3 text-xs text-muted">
          {{ query ? `No components match “${query}”.` : 'No components enabled for this page type.' }}
        </p>
      </section>

      <!-- Markdown blocks -->
      <section v-if="filteredSnippets.length" class="space-y-2 border-t border-default pt-3">
        <p class="text-xs font-medium text-muted">
          Markdown blocks
        </p>
        <div class="grid grid-cols-2 gap-1.5">
          <button
            v-for="snippet in filteredSnippets"
            :key="snippet.id"
            type="button"
            draggable="true"
            class="group flex cursor-grab items-center gap-2 rounded-md border border-default bg-default px-2.5 py-2 text-left transition-colors hover:border-primary/50 hover:bg-elevated/40 active:cursor-grabbing"
            :title="snippet.description"
            @click="insertSnippet(snippet)"
            @dragstart="dragSnippet($event, snippet)"
          >
            <UIcon :name="snippet.icon" class="size-3.5 shrink-0 text-muted group-hover:text-primary" aria-hidden="true" />
            <span class="truncate text-xs text-default">{{ snippet.label }}</span>
          </button>
        </div>
      </section>

      <!-- Document frontmatter bindings ($doc) -->
      <section v-if="filteredBindings.length" class="space-y-2 border-t border-default pt-3">
        <p class="text-xs font-medium text-muted">
          Document fields
        </p>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="key in filteredBindings"
            :key="key"
            type="button"
            draggable="true"
            class="inline-flex cursor-grab items-center gap-1 rounded-md border border-default bg-default px-2 py-1 font-mono text-[11px] text-default whitespace-nowrap transition-colors hover:border-primary/50 hover:bg-elevated/40 active:cursor-grabbing"
            title="Insert inline document binding"
            @click="emit('insert', bindingSnippet(key))"
            @dragstart="dragBinding($event, key)"
          >
            {{ bindingSnippet(key).text }}
          </button>
        </div>
      </section>
    </template>
  </div>
</template>
