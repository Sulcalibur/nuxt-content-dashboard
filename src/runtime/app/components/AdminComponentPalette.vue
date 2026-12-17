<script setup lang="ts">
import { computed, ref, watch } from 'vue'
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
 * The insert palette: the host's content components (with a small form for
 * their props and slots) and plain Markdown snippets. Rows can be clicked to
 * insert at the cursor, or dragged onto the editor to insert where dropped.
 * The page decides where the text goes; this component only produces it.
 */
const props = defineProps<{
  components: PaletteComponent[]
  /** All content document paths, used to offer internal site pages in link props. */
  documents?: string[]
  /** Current document frontmatter field keys, offered as inline `$doc` bindings. */
  frontmatterKeys?: string[]
  /** False for documents that are not Markdown. */
  enabled: boolean
  /** True while the media library is open for one of this palette's fields. */
  picking: boolean
}>()

const emit = defineEmits<{
  insert: [payload: { text: string; caret: number }]
  'pick-image': [set: (url: string, name: string) => void]
}>()

const open = defineModel<boolean>('open', { required: true })
const query = defineModel<string>('query', { required: true })

const selected = ref<PaletteComponent | null>(null)
const values = ref<Record<string, PaletteValue>>({})
const slotValues = ref<Record<string, string>>({})
const activeIndex = ref(0)
const pageQuery = ref('')
const iconQuery = ref('')
const openPicker = ref<string | null>(null)
const focusedLinkProp = ref<string | null>(null)
const linkActiveIndex = ref(0)

watch(open, (value) => {
  if (!value) {
    selected.value = null
    openPicker.value = null
    focusedLinkProp.value = null
  }
  activeIndex.value = 0
})

watch(query, () => {
  activeIndex.value = 0
})

const needle = computed(() => query.value.trim().toLowerCase())

const components = computed(() =>
  props.components.filter(
    (entry) =>
      !needle.value ||
      `${entry.name} ${entry.label} ${entry.description ?? ''}`
        .toLowerCase()
        .includes(needle.value),
  ),
)

const snippets = computed(() =>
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

/** Required props with no value yet. */
const missing = computed(
  () =>
    selected.value?.props.filter((prop) => {
      const value = values.value[prop.name]
      return prop.required && (value === undefined || value === '')
    }) ?? [],
)

function insertText(payload: { text: string; caret: number }) {
  emit('insert', payload)
  // The next opening starts from the full list.
  query.value = ''
  open.value = false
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
  // Nothing to ask: insert the snippet straight away.
  if (!entry.props.length && !slotCount(entry)) {
    insertText(componentBlock(entry, {}, {}))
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

function insert(entry: PaletteComponent) {
  insertText(componentBlock(entry, values.value, slotValues.value))
}

function insertSnippet(snippet: PaletteSnippet) {
  if (snippet.action === 'image') {
    emit('pick-image', (url, name) =>
      insertText({ text: `![${name}](${url})\n`, caret: 0 }),
    )
    return
  }
  insertText({ text: snippet.text, caret: snippet.caret ?? snippet.text.length })
}

/** Puts a payload on the drag so the editor can insert it where it is dropped. */
function startDrag(event: DragEvent, payload: DragPayload) {
  const transfer = event.dataTransfer
  if (!transfer) return
  transfer.setData(DRAG_MIME, encodeDragPayload(payload))
  transfer.effectAllowed = 'copy'
}

function dragComponent(event: DragEvent, entry: PaletteComponent) {
  // Components with props or slots need the form, so only the name travels;
  // the editor opens this palette on that component when it is dropped.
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

const totalItems = computed(
  () => components.value.length + snippets.value.length + filteredBindings.value.length,
)

function moveSelection(delta: number) {
  if (!totalItems.value || selected.value) return
  activeIndex.value = (activeIndex.value + delta + totalItems.value) % totalItems.value
}

function confirmSelection(): boolean {
  if (selected.value || !totalItems.value) return false
  const index = Math.max(0, Math.min(activeIndex.value, totalItems.value - 1))
  if (index < components.value.length) {
    const entry = components.value[index]
    if (entry) {
      choose(entry)
      return true
    }
    return false
  }
  const snippetIndex = index - components.value.length
  if (snippetIndex < snippets.value.length) {
    const snippet = snippets.value[snippetIndex]
    if (snippet) {
      insertSnippet(snippet)
      return true
    }
    return false
  }
  const bindingKey = filteredBindings.value[snippetIndex - snippets.value.length]
  if (bindingKey) {
    insertText(bindingSnippet(bindingKey))
    return true
  }
  return false
}

defineExpose({
  /** Opens the form for a component, or inserts it when it needs no values. */
  chooseByName(name: string) {
    const entry = props.components.find((item) => item.name === name)
    if (entry) choose(entry)
  },
  moveSelection,
  confirmSelection,
})
</script>

<template>
  <!-- Opening the media library moves focus out of the popover, which would
       otherwise close it and lose the form; it stays put while a pick is on. -->
  <UPopover v-model:open="open" :dismissible="!picking" :content="{ align: 'end' }">
    <UButton
      icon="i-lucide-component"
      label="Insert"
      size="xs"
      color="neutral"
      variant="ghost"
      :disabled="!enabled"
      @click="query = ''"
    />

    <template #content>
      <div class="w-80 max-w-[90vw] p-2">
        <!-- Form for the selected component -->
        <template v-if="selected">
          <div class="mb-2 flex items-center gap-1">
            <UButton
              icon="i-lucide-arrow-left"
              size="xs"
              color="neutral"
              variant="ghost"
              aria-label="Back to the list"
              @click="selected = null"
            />
            <span class="font-mono text-xs">{{ componentPrefix(selected) }}{{ selected.name }}</span>
          </div>
          <div class="mb-2.5 overflow-hidden rounded-lg border border-default bg-default">
            <div class="flex items-center justify-between border-b border-default bg-elevated/40 px-2.5 py-1">
              <span class="text-xs font-medium text-muted">Live preview</span>
            </div>
            <div class="pointer-events-none max-h-40 overflow-auto">
              <AdminPreviewMdc :content="previewMarkdown" mode="site" wrapper-class="!p-3 [&>*]:!my-0" />
            </div>
          </div>
          <form
            class="max-h-[45dvh] space-y-3 overflow-auto px-1"
            @submit.prevent="insert(selected)"
          >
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
                  label="Choose"
                  color="neutral"
                  variant="outline"
                  class="shrink-0"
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
              <div v-else-if="isLinkProp(prop.name)" class="relative space-y-1.5">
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
                  <UButton
                    icon="i-lucide-file-search"
                    color="neutral"
                    variant="outline"
                    aria-label="Choose an internal page"
                    :aria-expanded="openPicker === `page:${prop.name}`"
                    @click="openPicker = openPicker === `page:${prop.name}` ? null : `page:${prop.name}`; pageQuery = ''; focusedLinkProp = null"
                  />
                </UFieldGroup>
                <div
                  v-if="linkSuggestions(prop.name).length"
                  class="space-y-0.5 rounded-md border border-default bg-default p-1 shadow-md"
                >
                  <button
                    v-for="(page, index) in linkSuggestions(prop.name)"
                    :key="page.route"
                    type="button"
                    class="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left hover:bg-elevated"
                    :class="index === linkActiveIndex ? 'bg-elevated text-highlighted' : ''"
                    @mousedown.prevent="selectSuggestedPage(prop.name, page.route)"
                    @mouseenter="linkActiveIndex = index"
                  >
                    <span class="truncate text-xs text-highlighted">{{ page.label }}</span>
                    <span class="shrink-0 font-mono text-[10px] text-dimmed">{{ page.route }}</span>
                  </button>
                </div>
                <div v-if="openPicker === `page:${prop.name}`" class="space-y-1.5 rounded-md border border-default bg-elevated/40 p-2">
                  <UInput
                    v-model="pageQuery"
                    icon="i-lucide-search"
                    size="xs"
                    placeholder="Search site pages…"
                    class="w-full"
                  />
                  <div class="max-h-36 space-y-0.5 overflow-auto">
                    <p v-if="!filteredPages.length" class="px-2 py-2 text-center text-xs text-muted">
                      No pages match “{{ pageQuery }}”.
                    </p>
                    <button
                      v-for="page in filteredPages"
                      :key="page.route"
                      type="button"
                      class="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left hover:bg-elevated"
                      @click="values[prop.name] = page.route; openPicker = null"
                    >
                      <span class="truncate text-xs text-highlighted">{{ page.label }}</span>
                      <span class="shrink-0 font-mono text-[10px] text-dimmed">{{ page.route }}</span>
                    </button>
                  </div>
                </div>
              </div>
              <div v-else-if="isIconProp(prop.name)" class="space-y-1.5">
                <UFieldGroup class="w-full">
                  <UInput
                    v-model="values[prop.name]"
                    :icon="typeof values[prop.name] === 'string' && values[prop.name] ? String(values[prop.name]) : 'i-lucide-sparkles'"
                    placeholder="i-lucide-arrow-right"
                    class="w-full font-mono text-xs"
                  />
                  <UButton
                    icon="i-lucide-grid-2x2"
                    color="neutral"
                    variant="outline"
                    aria-label="Browse icons"
                    :aria-expanded="openPicker === `icon:${prop.name}`"
                    @click="openPicker = openPicker === `icon:${prop.name}` ? null : `icon:${prop.name}`; iconQuery = ''"
                  />
                </UFieldGroup>
                <div v-if="openPicker === `icon:${prop.name}`" class="space-y-1.5 rounded-md border border-default bg-elevated/40 p-2">
                  <div class="flex items-center gap-1.5">
                    <UInput
                      v-model="iconQuery"
                      icon="i-lucide-search"
                      size="xs"
                      placeholder="Search icons…"
                      class="w-full"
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
                  <p v-if="!filteredIcons.length" class="px-2 py-2 text-center text-xs text-muted">
                    No icons match “{{ iconQuery }}”.
                  </p>
                  <div v-else class="grid max-h-36 grid-cols-6 gap-1 overflow-auto">
                    <UTooltip v-for="item in filteredIcons" :key="item.name" :text="item.label">
                      <UButton
                        :icon="item.name"
                        size="xs"
                        square
                        :color="values[prop.name] === item.name ? 'primary' : 'neutral'"
                        :variant="values[prop.name] === item.name ? 'soft' : 'ghost'"
                        :aria-label="item.label"
                        @click="values[prop.name] = item.name; openPicker = null"
                      />
                    </UTooltip>
                  </div>
                </div>
              </div>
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
              <UButton
                label="Cancel"
                size="sm"
                color="neutral"
                variant="ghost"
                @click="selected = null"
              />
              <UButton type="submit" label="Insert" size="sm" :disabled="missing.length > 0" />
            </div>
          </form>
        </template>

        <!-- Search and list -->
        <template v-else>
          <UInput
            v-model="query"
            icon="i-lucide-search"
            placeholder="Search components…"
            size="sm"
            class="mb-2 w-full"
            aria-label="Search components and snippets"
            autofocus
          />
          <p class="mb-1.5 px-2 text-[11px] text-muted">
            Type <span class="rounded bg-elevated px-1 py-0.5 font-mono text-[10px]">//</span> in the editor, drag a block, or click to insert.
          </p>
          <div class="max-h-[50dvh] overflow-auto">
            <p v-if="!components.length && !snippets.length && !filteredBindings.length" class="px-2 py-4 text-sm text-muted">
              Nothing matches “{{ query }}”.
            </p>

            <template v-if="components.length">
              <p class="px-2 py-1 text-xs font-medium text-muted">
                Components
              </p>
              <button
                v-for="(entry, index) of components"
                :key="entry.name"
                type="button"
                draggable="true"
                class="group flex w-full cursor-grab items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-elevated active:cursor-grabbing"
                :class="index === activeIndex ? 'bg-elevated text-highlighted' : ''"
                title="Drag into the editor, or click to add"
                @click="choose(entry)"
                @mouseenter="activeIndex = index"
                @dragstart="dragComponent($event, entry)"
              >
                <UIcon name="i-lucide-box" class="mt-0.5 size-3.5 shrink-0 text-muted" aria-hidden="true" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm">{{ entry.label }}</span>
                  <span class="flex items-center gap-2 text-[11px] text-dimmed">
                    <span class="truncate font-mono">{{ componentPrefix(entry) }}{{ entry.name }}</span>
                    <span v-if="entry.props.length" class="shrink-0 tabular-nums">{{ entry.props.length }} {{ entry.props.length === 1 ? 'prop' : 'props' }}</span>
                    <span v-if="slotCount(entry)" class="shrink-0 tabular-nums">{{ slotCount(entry) }} {{ slotCount(entry) === 1 ? 'slot' : 'slots' }}</span>
                    <span v-else class="shrink-0">inline</span>
                  </span>
                </span>
                <UIcon name="i-lucide-grip-vertical" class="mt-0.5 size-3.5 shrink-0 text-dimmed opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
              </button>
            </template>

            <template v-if="snippets.length">
              <p class="mt-1 px-2 py-1 text-xs font-medium text-muted">
                Markdown
              </p>
              <button
                v-for="(snippet, index) of snippets"
                :key="snippet.id"
                type="button"
                draggable="true"
                class="group flex w-full cursor-grab items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-elevated active:cursor-grabbing"
                :class="components.length + index === activeIndex ? 'bg-elevated text-highlighted' : ''"
                title="Drag into the editor, or click to add"
                @click="insertSnippet(snippet)"
                @mouseenter="activeIndex = components.length + index"
                @dragstart="dragSnippet($event, snippet)"
              >
                <UIcon :name="snippet.icon" class="mt-0.5 size-3.5 shrink-0 text-muted" aria-hidden="true" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm">{{ snippet.label }}</span>
                  <span class="block truncate text-[11px] text-muted">{{ snippet.description }}</span>
                </span>
                <UIcon name="i-lucide-grip-vertical" class="mt-0.5 size-3.5 shrink-0 text-dimmed opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
              </button>
            </template>

            <template v-if="filteredBindings.length">
              <p class="mt-1 px-2 py-1 text-xs font-medium text-muted">
                Document fields
              </p>
              <button
                v-for="(key, index) of filteredBindings"
                :key="key"
                type="button"
                draggable="true"
                class="group flex w-full cursor-grab items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-elevated active:cursor-grabbing"
                :class="components.length + snippets.length + index === activeIndex ? 'bg-elevated text-highlighted' : ''"
                title="Drag into the editor, or click to bind"
                @click="insertText(bindingSnippet(key))"
                @mouseenter="activeIndex = components.length + snippets.length + index"
                @dragstart="dragBinding($event, key)"
              >
                <UIcon name="i-lucide-braces" class="size-3.5 shrink-0 text-muted" aria-hidden="true" />
                <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ bindingSnippet(key).text }}</span>
                <UIcon name="i-lucide-grip-vertical" class="size-3.5 shrink-0 text-dimmed opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
              </button>
            </template>
          </div>
        </template>
      </div>
    </template>
  </UPopover>
</template>
