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

/**
 * The insert palette: the host's content components (with a small form for
 * their props and slots) and plain Markdown snippets. Rows can be clicked to
 * insert at the cursor, or dragged onto the editor to insert where dropped.
 * The page decides where the text goes; this component only produces it.
 */
const props = defineProps<{
  components: PaletteComponent[]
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

watch(open, (value) => {
  if (!value) selected.value = null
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

function choose(entry: PaletteComponent) {
  // Nothing to ask: insert the block straight away.
  if (!entry.props.length && !entry.slots.length) {
    insertText(componentBlock(entry, {}, {}))
    return
  }
  selected.value = entry
  values.value = Object.fromEntries(
    entry.props.map((prop) => [
      prop.name,
      prop.type === 'boolean' ? false : (prop.options?.[0] ?? ''),
    ]),
  )
  slotValues.value = Object.fromEntries(entry.slots.map((slot) => [slot, '']))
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
    entry.props.length || entry.slots.length
      ? { kind: 'component', name: entry.name }
      : { kind: 'insert', ...componentBlock(entry, {}, {}) },
  )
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
  /** Opens the form for a component, or inserts it when it needs no values. */
  chooseByName(name: string) {
    const entry = props.components.find((item) => item.name === name)
    if (entry) choose(entry)
  },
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
            <span class="font-mono text-xs">::{{ selected.name }}</span>
          </div>
          <form
            class="max-h-[50dvh] space-y-3 overflow-auto px-1"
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
              <div v-else-if="prop.type === 'image'" class="flex gap-1">
                <UInput
                  v-model="values[prop.name]"
                  placeholder="/uploads/photo.jpg"
                  class="w-full"
                />
                <UButton
                  icon="i-lucide-image"
                  label="Choose"
                  size="sm"
                  color="neutral"
                  variant="outline"
                  class="shrink-0"
                  @click="emit('pick-image', (url: string) => (values[prop.name] = url))"
                />
              </div>
              <UTextarea
                v-else-if="prop.type === 'json'"
                v-model="values[prop.name]"
                :rows="3"
                placeholder='["one", "two"]'
                class="w-full font-mono text-xs"
              />
              <UInput
                v-else
                v-model="values[prop.name]"
                :type="prop.type === 'number' ? 'number' : 'text'"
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
            Drag a block into the editor, or click to add it at the cursor.
          </p>
          <div class="max-h-[50dvh] overflow-auto">
            <p v-if="!components.length && !snippets.length" class="px-2 py-4 text-sm text-muted">
              Nothing matches “{{ query }}”.
            </p>

            <template v-if="components.length">
              <p class="px-2 py-1 font-mono text-[10px] tracking-wider text-dimmed uppercase">
                Components
              </p>
              <button
                v-for="entry of components"
                :key="entry.name"
                type="button"
                draggable="true"
                class="group flex w-full cursor-grab items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-elevated active:cursor-grabbing"
                title="Drag into the editor, or click to add"
                @click="choose(entry)"
                @dragstart="dragComponent($event, entry)"
              >
                <UIcon name="i-lucide-box" class="mt-0.5 size-3.5 shrink-0 text-muted" aria-hidden="true" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm">{{ entry.label }}</span>
                  <span class="block truncate font-mono text-[10px] text-dimmed">
                    ::{{ entry.name }}
                    <template v-if="entry.props.length"> · {{ entry.props.length }} props</template>
                    <template v-if="entry.slots.length"> · {{ entry.slots.length }} slots</template>
                  </span>
                </span>
                <UIcon name="i-lucide-grip-vertical" class="mt-0.5 size-3.5 shrink-0 text-dimmed opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
              </button>
            </template>

            <template v-if="snippets.length">
              <p class="mt-1 px-2 py-1 font-mono text-[10px] tracking-wider text-dimmed uppercase">
                Markdown
              </p>
              <button
                v-for="snippet of snippets"
                :key="snippet.id"
                type="button"
                draggable="true"
                class="group flex w-full cursor-grab items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-elevated active:cursor-grabbing"
                title="Drag into the editor, or click to add"
                @click="insertSnippet(snippet)"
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
          </div>
        </template>
      </div>
    </template>
  </UPopover>
</template>
