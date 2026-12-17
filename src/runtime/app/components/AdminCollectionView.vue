<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ContentDocumentMeta } from '../composables/useContentDashboardApi'
import { humanizeKey, matchPageType, type ResolvedPageType } from '../utils/page-types'
import { isImageUrl } from '../utils/assets'

/**
 * Kirby-style folder collection overview: clicking a folder in the sidebar
 * shows a scannable table for articles/data or a visual card grid for photos,
 * with quick Create, Open, Duplicate, and Delete actions.
 */
const props = defineProps<{
  folder: string
  items: ContentDocumentMeta[]
  types: ResolvedPageType[]
}>()

const emit = defineEmits<{
  open: [path: string]
  duplicate: [path: string]
  delete: [path: string]
  create: [folder: string]
}>()

const query = ref('')
const status = ref<'all' | 'draft' | 'published'>('all')

const folderType = computed(() => {
  const first = props.items[0]
  return first ? matchPageType(first.path, props.types) : null
})

const viewMode = ref<'list' | 'grid'>('list')

watch(
  [() => props.folder, folderType],
  ([, type]) => {
    query.value = ''
    status.value = 'all'
    viewMode.value = type?.editorLayout === 'media' ? 'grid' : 'list'
  },
  { immediate: true },
)

const heading = computed(() =>
  props.folder ? humanizeKey(props.folder.split('/').pop() ?? props.folder) : 'Root folder',
)

const hasDrafts = computed(() => props.items.some((item) => typeof item.draft === 'boolean'))

const filtered = computed(() => {
  const needle = query.value.trim().toLowerCase()
  return props.items.filter((item) => {
    if (status.value === 'draft' && item.draft !== true) return false
    if (status.value === 'published' && item.draft !== false) return false
    if (!needle) return true
    return `${item.path} ${item.title ?? ''} ${item.description ?? ''}`.toLowerCase().includes(needle)
  })
})

function displayTitle(item: ContentDocumentMeta): string {
  if (item.title) return item.title
  const name = item.path.slice(item.path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return humanizeKey(dot > 0 ? name.slice(0, dot) : name)
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}
</script>

<template>
  <div class="mx-auto w-full max-w-5xl space-y-5 p-6 lg:p-8">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <span class="grid size-10 place-items-center rounded-lg border border-default bg-elevated text-muted">
          <UIcon :name="folderType?.icon ?? 'i-lucide-folder-open'" class="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 class="text-lg font-semibold tracking-tight text-highlighted">{{ heading }}</h2>
          <p class="font-mono text-[11px] text-dimmed">
            {{ folder || '/' }} · {{ items.length }} {{ items.length === 1 ? 'file' : 'files' }}
          </p>
        </div>
      </div>

      <div class="flex items-center gap-2">
        <UFieldGroup size="xs">
          <UButton
            icon="i-lucide-list"
            :color="viewMode === 'list' ? 'primary' : 'neutral'"
            :variant="viewMode === 'list' ? 'soft' : 'outline'"
            aria-label="List view"
            @click="viewMode = 'list'"
          />
          <UButton
            icon="i-lucide-layout-grid"
            :color="viewMode === 'grid' ? 'primary' : 'neutral'"
            :variant="viewMode === 'grid' ? 'soft' : 'outline'"
            aria-label="Grid view"
            @click="viewMode = 'grid'"
          />
        </UFieldGroup>
        <UButton
          icon="i-lucide-plus"
          :label="`New ${folderType?.label?.toLowerCase() ?? 'document'}`"
          size="sm"
          @click="emit('create', folder)"
        />
      </div>
    </div>

    <!-- Filter bar -->
    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model="query"
        icon="i-lucide-search"
        placeholder="Filter items…"
        size="sm"
        class="w-64"
        aria-label="Filter folder items"
      />
      <UFieldGroup v-if="hasDrafts" size="xs">
        <UButton
          v-for="tab in ([
            { value: 'all', label: 'All' },
            { value: 'draft', label: 'Drafts' },
            { value: 'published', label: 'Published' },
          ] as const)"
          :key="tab.value"
          :label="tab.label"
          :color="status === tab.value ? 'primary' : 'neutral'"
          :variant="status === tab.value ? 'soft' : 'outline'"
          @click="status = tab.value"
        />
      </UFieldGroup>
    </div>

    <!-- Empty -->
    <UEmpty
      v-if="!filtered.length"
      icon="i-lucide-folder-search"
      title="No matching documents"
      description="Try clearing the filter or create a new document in this folder."
      variant="subtle"
    />

    <!-- Visual Grid (Photos / Media) -->
    <ul v-else-if="viewMode === 'grid'" class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <li
        v-for="item in filtered"
        :key="item.path"
        class="group flex flex-col overflow-hidden rounded-lg border border-default bg-default transition-colors hover:border-accented"
      >
        <button
          type="button"
          class="relative block aspect-[4/3] w-full overflow-hidden bg-elevated text-left"
          @click="emit('open', item.path)"
        >
          <img
            v-if="item.image && isImageUrl(item.image)"
            :src="item.image"
            :alt="displayTitle(item)"
            loading="lazy"
            class="size-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
          >
          <span v-else class="flex size-full items-center justify-center text-dimmed">
            <UIcon :name="folderType?.icon ?? 'i-lucide-file-text'" class="size-8" aria-hidden="true" />
          </span>
          <UBadge
            v-if="typeof item.draft === 'boolean'"
            :color="item.draft ? 'warning' : 'success'"
            variant="subtle"
            size="xs"
            class="absolute top-2 right-2"
          >
            {{ item.draft ? 'Draft' : 'Published' }}
          </UBadge>
        </button>

        <div class="flex items-start justify-between gap-2 p-3">
          <button type="button" class="min-w-0 flex-1 text-left" @click="emit('open', item.path)">
            <p class="truncate text-sm font-medium text-highlighted">{{ displayTitle(item) }}</p>
            <p class="mt-0.5 truncate font-mono text-[11px] text-dimmed">
              {{ fileName(item.path) }}<template v-if="item.date"> · {{ item.date }}</template>
            </p>
          </button>
          <div class="flex shrink-0 items-center gap-0.5">
            <UTooltip text="Duplicate">
              <UButton icon="i-lucide-copy-plus" size="xs" color="neutral" variant="ghost" :aria-label="`Duplicate ${item.path}`" @click="emit('duplicate', item.path)" />
            </UTooltip>
            <UTooltip text="Delete">
              <UButton icon="i-lucide-trash-2" size="xs" color="error" variant="ghost" :aria-label="`Delete ${item.path}`" @click="emit('delete', item.path)" />
            </UTooltip>
          </div>
        </div>
      </li>
    </ul>

    <!-- Scannable List / Table -->
    <div v-else class="overflow-hidden rounded-lg border border-default">
      <ul class="divide-y divide-default">
        <li
          v-for="item in filtered"
          :key="item.path"
          class="flex items-center gap-3 bg-default px-4 py-3 transition-colors hover:bg-elevated/50"
        >
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-3 text-left"
            @click="emit('open', item.path)"
          >
            <img
              v-if="item.image && isImageUrl(item.image)"
              :src="item.image"
              alt=""
              loading="lazy"
              class="size-9 shrink-0 rounded border border-default bg-elevated object-cover"
            >
            <span v-else class="grid size-9 shrink-0 place-items-center rounded border border-default bg-elevated text-muted">
              <UIcon :name="folderType?.icon ?? 'i-lucide-file-text'" class="size-4" aria-hidden="true" />
            </span>

            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium text-highlighted">{{ displayTitle(item) }}</p>
              <p class="truncate text-xs text-muted">
                <span class="font-mono text-[11px] text-dimmed">{{ fileName(item.path) }}</span>
                <template v-if="item.description"> · {{ item.description }}</template>
              </p>
            </div>
          </button>

          <span v-if="item.date" class="hidden shrink-0 font-mono text-xs text-dimmed sm:inline">
            {{ item.date }}
          </span>

          <UBadge
            v-if="typeof item.draft === 'boolean'"
            :color="item.draft ? 'warning' : 'success'"
            variant="subtle"
            size="xs"
            class="shrink-0"
          >
            {{ item.draft ? 'Draft' : 'Published' }}
          </UBadge>

          <div class="flex shrink-0 items-center gap-0.5">
            <UTooltip text="Duplicate">
              <UButton icon="i-lucide-copy-plus" size="xs" color="neutral" variant="ghost" :aria-label="`Duplicate ${item.path}`" @click="emit('duplicate', item.path)" />
            </UTooltip>
            <UTooltip text="Delete">
              <UButton icon="i-lucide-trash-2" size="xs" color="error" variant="ghost" :aria-label="`Delete ${item.path}`" @click="emit('delete', item.path)" />
            </UTooltip>
          </div>
        </li>
      </ul>
    </div>
  </div>
</template>
