<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import type { ContentDocumentMeta, ContentSearchMatch } from '../composables/useContentDashboardApi'
import { useContentDashboardApi } from '../composables/useContentDashboardApi'
import { matchPageType, type ResolvedPageType } from '../utils/page-types'

interface DocumentGroup {
  folder: string
  documents: string[]
}

interface OverviewItem {
  path: string
  label: string
  icon: string
}

const props = defineProps<{
  documents: string[]
  meta?: ContentDocumentMeta[]
  selected: string | null
  selectedFolder?: string | null
  /** True when the full-page Media library workspace is active. */
  mediaActive?: boolean
  /** Page types, used to promote `sidebar: 'overview'` items out of folders. */
  types?: ResolvedPageType[]
  /** The list is still being fetched. */
  loading?: boolean
  /** The dashboard sidebar is collapsed to icons. */
  collapsed?: boolean
}>()

const emit = defineEmits<{
  select: [path: string, line?: number]
  'select-folder': [folder: string]
  'select-media': []
  create: []
}>()

const api = useContentDashboardApi()
const filter = ref('')
const statusFilter = ref<'all' | 'draft' | 'published'>('all')

const metaByPath = computed(() => {
  const map = new Map<string, ContentDocumentMeta>()
  for (const entry of props.meta ?? []) map.set(entry.path, entry)
  return map
})

const hasDraftableDocs = computed(() =>
  (props.meta ?? []).some((entry) => typeof entry.draft === 'boolean'),
)

function matchesStatus(path: string): boolean {
  if (statusFilter.value === 'all') return true
  const draft = metaByPath.value.get(path)?.draft
  if (statusFilter.value === 'draft') return draft === true
  return draft === false
}

function isDraftDoc(path: string): boolean {
  return metaByPath.value.get(path)?.draft === true
}

/** Documents whose page type promotes them to the top-level Overview section. */
const overviewItems = computed<OverviewItem[]>(() => {
  const query = filter.value.trim().toLowerCase()
  const items: OverviewItem[] = []
  for (const document of props.documents) {
    const type = matchPageType(document, props.types)
    if (type?.sidebar !== 'overview') continue
    if (query && !`${document} ${type.label}`.toLowerCase().includes(query)) continue
    items.push({ path: document, label: type.label, icon: type.icon })
  }
  return items
})

const overviewPaths = computed(() => new Set(overviewItems.value.map((item) => item.path)))

const groups = computed<DocumentGroup[]>(() => {
  const query = filter.value.trim().toLowerCase()
  const byFolder = new Map<string, string[]>()
  for (const document of props.documents) {
    if (overviewPaths.value.has(document)) continue
    const type = matchPageType(document, props.types)
    if (type?.sidebar === 'overview') continue
    if (!matchesStatus(document)) continue
    if (query && !document.toLowerCase().includes(query)) continue
    const separator = document.lastIndexOf('/')
    const folder = separator === -1 ? '' : document.slice(0, separator)
    const bucket = byFolder.get(folder)
    if (bucket) bucket.push(document)
    else byFolder.set(folder, [document])
  }
  return [...byFolder.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([folder, documents]) => ({ folder, documents }))
})

const visibleCount = computed(
  () => overviewItems.value.length + groups.value.reduce((total, group) => total + group.documents.length, 0),
)

// Folders stay open until collapsed. While a filter is active every matching
// folder opens; collapsing one then is remembered only for that filter.
const collapsedFolders = ref<Set<string>>(new Set())
const filterCollapsedFolders = ref<Set<string>>(new Set())
const filterActive = computed(() => filter.value.trim().length > 0)

function folderOf(path: string): string {
  const separator = path.lastIndexOf('/')
  return separator === -1 ? '' : path.slice(0, separator)
}

/** While filtering, collapse state is kept per filter so leaving restores it. */
function collapsedSet(): Set<string> {
  return filterActive.value ? filterCollapsedFolders.value : collapsedFolders.value
}

function isGroupOpen(folder: string): boolean {
  return !collapsedSet().has(folder)
}

function setGroupOpen(folder: string, open: boolean): void {
  const next = new Set(collapsedSet())
  if (open) next.delete(folder)
  else next.add(folder)
  if (filterActive.value) filterCollapsedFolders.value = next
  else collapsedFolders.value = next
}

// A selected document should always be visible, even if its folder was
// collapsed or it was opened from search.
watch(
  () => props.selected,
  (path) => {
    if (!path) return
    const folder = folderOf(path)
    if (!collapsedFolders.value.has(folder)) return
    const next = new Set(collapsedFolders.value)
    next.delete(folder)
    collapsedFolders.value = next
  },
  { immediate: true },
)

// Full-text search runs on the server, debounced while the filter is typed.
const contentMatches = ref<ContentSearchMatch[]>([])
const searching = ref(false)
let searchTimer: ReturnType<typeof setTimeout> | undefined
onScopeDispose(() => clearTimeout(searchTimer))

watch(filter, (value) => {
  if (filterCollapsedFolders.value.size) filterCollapsedFolders.value = new Set()
  clearTimeout(searchTimer)
  const query = value.trim()
  if (query.length < 2) {
    contentMatches.value = []
    searching.value = false
    return
  }
  searchTimer = setTimeout(async () => {
    searching.value = true
    try {
      contentMatches.value = (await api.searchContent(query)).matches
    } catch {
      contentMatches.value = []
    } finally {
      searching.value = false
    }
  }, 300)
})

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function baseName(path: string): string {
  const name = fileName(path)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

function extension(path: string): string {
  const name = fileName(path)
  return name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''
}
</script>

<template>
  <nav aria-label="Content documents" class="min-w-0">
    <template v-if="!collapsed">
      <div class="flex items-center justify-between gap-2 px-1">
        <h2 class="text-xs font-medium text-muted">
          Documents
          <span class="ml-1 text-dimmed tabular-nums">{{ documents.length }}</span>
        </h2>
        <UTooltip text="New page or folder">
          <UButton
            icon="i-lucide-plus"
            size="xs"
            color="neutral"
            variant="ghost"
            aria-label="New page or folder"
            @click="emit('create')"
          />
        </UTooltip>
      </div>

      <UInput
        v-model="filter"
        icon="i-lucide-search"
        placeholder="Filter or search…"
        size="sm"
        class="mt-3 w-full"
        aria-label="Filter or search documents"
      />

      <div v-if="hasDraftableDocs" class="mt-2 grid grid-cols-3 gap-1">
        <UButton
          v-for="item in ([
            { value: 'all', label: 'All' },
            { value: 'draft', label: 'Drafts' },
            { value: 'published', label: 'Published' },
          ] as const)"
          :key="item.value"
          :label="item.label"
          size="xs"
          block
          :color="statusFilter === item.value ? 'primary' : 'neutral'"
          :variant="statusFilter === item.value ? 'soft' : 'ghost'"
          :aria-pressed="statusFilter === item.value"
          @click="statusFilter = item.value"
        />
      </div>
    </template>

    <div :class="collapsed ? 'mt-1' : 'mt-4'">
      <div v-if="loading" class="space-y-2 px-1 py-2" role="status" aria-live="polite">
        <span class="sr-only">Loading documents…</span>
        <div v-for="row in 6" :key="row" class="flex items-center gap-2 py-1" :class="collapsed ? 'justify-center' : ''">
          <USkeleton class="size-3.5 shrink-0 rounded-sm" />
          <USkeleton v-if="!collapsed" class="h-3 rounded-sm" :style="{ width: `${45 + ((row * 13) % 40)}%` }" />
        </div>
      </div>
      <p v-else-if="!documents.length" class="px-1 py-6 text-sm text-muted" :class="collapsed ? 'sr-only' : ''">No documents yet.</p>
      <p v-else-if="!visibleCount" class="px-1 py-6 text-sm text-muted">No files match “{{ filter }}”.</p>

      <!-- Top-level Overview (Site settings & Media library, never nested in a folder) -->
      <section :class="collapsed ? 'mb-3 border-b border-default pb-2' : 'mb-5 border-b border-default pb-4'">
        <p v-if="!collapsed" class="px-1 py-1 text-xs font-medium text-dimmed">
          Overview
        </p>
        <ul :class="collapsed ? 'space-y-1' : 'mt-1 space-y-px'">
          <li v-for="item in overviewItems" :key="item.path" :class="collapsed ? 'flex justify-center' : ''">
            <UTooltip v-if="collapsed" :text="item.label" :content="{ side: 'right' }">
              <UButton
                :icon="item.icon"
                color="neutral"
                :variant="item.path === selected && !mediaActive ? 'soft' : 'ghost'"
                square
                size="sm"
                :aria-label="item.label"
                :aria-current="item.path === selected && !mediaActive ? 'true' : undefined"
                @click="emit('select', item.path)"
              />
            </UTooltip>
            <button
              v-else
              type="button"
              class="group flex w-full items-center gap-2 rounded-md py-1.5 px-2.5 text-left transition-colors"
              :class="item.path === selected && !mediaActive
                ? 'bg-elevated font-medium text-highlighted'
                : 'text-muted hover:bg-elevated/60 hover:text-default'"
              :title="item.path"
              :aria-current="item.path === selected && !mediaActive ? 'true' : undefined"
              @click="emit('select', item.path)"
            >
              <UIcon
                :name="item.icon"
                class="size-3.5 shrink-0"
                :class="item.path === selected && !mediaActive ? 'text-primary' : ''"
                aria-hidden="true"
              />
              <span class="truncate text-xs font-medium">{{ item.label }}</span>
            </button>
          </li>
          <li :class="collapsed ? 'flex justify-center' : ''">
            <UTooltip v-if="collapsed" text="Media library" :content="{ side: 'right' }">
              <UButton
                icon="i-lucide-images"
                color="neutral"
                :variant="mediaActive ? 'soft' : 'ghost'"
                square
                size="sm"
                aria-label="Media library"
                :aria-current="mediaActive ? 'page' : undefined"
                @click="emit('select-media')"
              />
            </UTooltip>
            <button
              v-else
              type="button"
              class="group flex w-full items-center gap-2 rounded-md py-1.5 px-2.5 text-left transition-colors"
              :class="mediaActive
                ? 'bg-elevated font-medium text-highlighted'
                : 'text-muted hover:bg-elevated/60 hover:text-default'"
              :aria-current="mediaActive ? 'page' : undefined"
              @click="emit('select-media')"
            >
              <UIcon
                name="i-lucide-images"
                class="size-3.5 shrink-0"
                :class="mediaActive ? 'text-primary' : ''"
                aria-hidden="true"
              />
              <span class="truncate text-xs font-medium">Media library</span>
            </button>
          </li>
        </ul>
      </section>

      <template v-for="group in groups" :key="group.folder">
        <!-- Icon-only sidebar: no folder headers, so nothing to collapse. -->
        <section v-if="collapsed" class="mb-2">
          <ul class="space-y-1">
            <li v-for="document in group.documents" :key="document" class="flex justify-center">
              <UTooltip :text="document" :content="{ side: 'right' }">
                <UButton
                  icon="i-lucide-file-text"
                  color="neutral"
                  :variant="document === selected ? 'soft' : 'ghost'"
                  square
                  size="sm"
                  :aria-label="document"
                  :aria-current="document === selected ? 'true' : undefined"
                  @click="emit('select', document)"
                />
              </UTooltip>
            </li>
          </ul>
        </section>

        <UCollapsible
          v-else
          as="section"
          class="mb-5"
          :open="isGroupOpen(group.folder)"
          @update:open="(open: boolean) => setGroupOpen(group.folder, open)"
        >
          <template #default="{ open }">
            <div class="sticky top-0 z-1 flex w-full items-center gap-0.5 rounded-sm bg-default py-0.5">
              <button
                type="button"
                class="grid size-5 shrink-0 cursor-pointer place-items-center rounded-sm text-dimmed transition-colors hover:bg-elevated hover:text-muted"
                :aria-label="`${open ? 'Collapse' : 'Expand'} ${group.folder || 'root'} folder`"
              >
                <UIcon
                  name="i-lucide-chevron-right"
                  class="size-3 shrink-0 transition-transform duration-200"
                  :class="open ? 'rotate-90' : ''"
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm px-1 py-0.5 text-left text-xs font-medium whitespace-nowrap transition-colors"
                :class="selectedFolder === group.folder && !selected && !mediaActive
                  ? 'bg-elevated text-highlighted'
                  : 'text-dimmed hover:text-muted'"
                :title="`Open ${group.folder || 'root'} overview`"
                @click.stop="emit('select-folder', group.folder)"
              >
                <UIcon name="i-lucide-folder-closed" class="size-3 shrink-0" aria-hidden="true" />
                <span class="truncate">{{ group.folder || 'Root pages' }}</span>
                <span class="ml-auto tabular-nums">{{ group.documents.length }}</span>
              </button>
            </div>
          </template>

          <template #content>
            <ul class="mt-1 space-y-px">
              <li v-for="document in group.documents" :key="document">
                <button
                  type="button"
                  class="group flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap transition-colors"
                  :class="document === selected && !mediaActive
                    ? 'bg-elevated font-medium text-highlighted'
                    : 'text-muted hover:bg-elevated/60 hover:text-default'"
                  :title="document"
                  :aria-current="document === selected && !mediaActive ? 'true' : undefined"
                  @click="emit('select', document)"
                >
                  <UIcon
                    name="i-lucide-file-text"
                    class="size-3.5 shrink-0"
                    :class="document === selected && !mediaActive ? 'text-primary' : ''"
                    aria-hidden="true"
                  />
                  <span class="truncate font-mono text-xs">{{ baseName(document) }}</span>
                  <span
                    v-if="isDraftDoc(document)"
                    class="size-1.5 shrink-0 rounded-full bg-warning"
                    title="Draft"
                  />
                  <span class="ml-auto shrink-0 font-mono text-[10px] text-dimmed lowercase">{{ extension(document) }}</span>
                </button>
              </li>
            </ul>
          </template>
        </UCollapsible>
      </template>

      <!-- Full-text matches, shown while a filter is typed -->
      <section v-if="!collapsed && filter.trim().length >= 2" class="mt-2 border-t border-default pt-3">
        <h3 class="flex items-center gap-1.5 px-1 py-1 text-xs font-medium text-dimmed">
          <UIcon name="i-lucide-text-search" class="size-3" aria-hidden="true" />
          In content
        </h3>
        <p v-if="searching" class="flex items-center gap-2 px-1 py-2 text-xs text-muted">
          <UIcon name="i-lucide-loader-circle" class="size-3 motion-safe:animate-spin" aria-hidden="true" />
          Searching…
        </p>
        <p v-else-if="!contentMatches.length" class="px-1 py-2 text-xs text-muted">No content matches.</p>
        <ul v-else class="space-y-1">
          <li v-for="(match, index) in contentMatches.slice(0, 20)" :key="`${match.path}:${match.line}:${index}`">
            <button
              type="button"
              class="w-full rounded-md px-2 py-1.5 text-left hover:bg-elevated"
              @click="emit('select', match.path, match.line)"
            >
              <span class="block truncate font-mono text-[10px] text-dimmed">{{ match.path }}:{{ match.line }}</span>
              <span class="block truncate text-xs text-muted">{{ match.text }}</span>
            </button>
          </li>
        </ul>
      </section>
    </div>
  </nav>
</template>
