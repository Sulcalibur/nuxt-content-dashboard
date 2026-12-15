<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import type { ContentSearchMatch } from '../composables/useContentDashboardApi'
import { useContentDashboardApi } from '../composables/useContentDashboardApi'

interface DocumentGroup {
  folder: string
  documents: string[]
}

const props = defineProps<{
  documents: string[]
  selected: string | null
  /** The list is still being fetched. */
  loading?: boolean
  /** The dashboard sidebar is collapsed to icons. */
  collapsed?: boolean
}>()

const emit = defineEmits<{ select: [path: string, line?: number] }>()

const api = useContentDashboardApi()
const filter = ref('')

const groups = computed<DocumentGroup[]>(() => {
  const query = filter.value.trim().toLowerCase()
  const byFolder = new Map<string, string[]>()
  for (const document of props.documents) {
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

const visibleCount = computed(() => groups.value.reduce((total, group) => total + group.documents.length, 0))

// Full-text search runs on the server, debounced while the filter is typed.
const contentMatches = ref<ContentSearchMatch[]>([])
const searching = ref(false)
let searchTimer: ReturnType<typeof setTimeout> | undefined
onScopeDispose(() => clearTimeout(searchTimer))

watch(filter, (value) => {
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

function extension(path: string): string {
  const name = fileName(path)
  return name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''
}
</script>

<template>
  <nav aria-label="Content documents" class="min-w-0">
    <template v-if="!collapsed">
      <div class="flex items-center justify-between gap-2 px-1">
        <h2 class="font-mono text-[11px] tracking-wider text-muted uppercase">
          Documents
          <span class="ml-1 text-dimmed">{{ documents.length }}</span>
        </h2>
      </div>

      <UInput
        v-model="filter"
        icon="i-lucide-search"
        placeholder="Filter or search content…"
        size="sm"
        class="mt-3 w-full"
        aria-label="Filter or search documents"
      />
    </template>

    <div :class="collapsed ? 'mt-1' : 'mt-4'">
      <p v-if="loading" class="space-y-2 px-1 py-2" aria-live="polite">
        <span class="sr-only">Loading documents…</span>
        <span v-for="row in 6" :key="row" class="flex items-center gap-2 py-1">
          <span class="size-3.5 shrink-0 animate-pulse rounded-sm bg-elevated" />
          <span v-if="!collapsed" class="h-3 animate-pulse rounded-sm bg-elevated" :style="{ width: `${45 + ((row * 13) % 40)}%` }" />
        </span>
      </p>
      <p v-else-if="!documents.length" class="px-1 py-6 text-sm text-muted" :class="collapsed ? 'sr-only' : ''">No documents yet.</p>
      <p v-else-if="!visibleCount" class="px-1 py-6 text-sm text-muted">No files match “{{ filter }}”.</p>

      <section v-for="group in groups" :key="group.folder" :class="collapsed ? 'mb-2' : 'mb-5'">
        <h3
          v-if="!collapsed"
          class="sticky top-0 z-1 flex items-center gap-1.5 bg-default px-1 py-1 font-mono text-[10px] tracking-[0.15em] text-dimmed uppercase"
        >
          <UIcon name="i-lucide-folder-closed" class="size-3" aria-hidden="true" />
          <span class="truncate">{{ group.folder || '/' }}</span>
          <span class="ml-auto">{{ group.documents.length }}</span>
        </h3>
        <ul :class="collapsed ? 'space-y-1' : 'mt-1 space-y-px'">
          <li v-for="document in group.documents" :key="document">
            <UTooltip v-if="collapsed" :text="document" :content="{ side: 'right' }">
              <UButton
                icon="i-lucide-file-text"
                color="neutral"
                :variant="document === selected ? 'soft' : 'ghost'"
                square
                size="sm"
                class="mx-auto"
                :aria-label="document"
                :aria-current="document === selected ? 'true' : undefined"
                @click="emit('select', document)"
              />
            </UTooltip>
            <button
              v-else
              type="button"
              class="group flex w-full items-center gap-2 rounded-md border-l-2 py-1.5 pr-2 pl-2.5 text-left transition-colors"
              :class="document === selected
                ? 'border-primary bg-elevated text-highlighted'
                : 'border-transparent text-muted hover:border-muted hover:bg-elevated/60 hover:text-default'"
              :aria-current="document === selected ? 'true' : undefined"
              @click="emit('select', document)"
            >
              <UIcon name="i-lucide-file-text" class="size-3.5 shrink-0" aria-hidden="true" />
              <span class="truncate font-mono text-xs">{{ fileName(document) }}</span>
              <span class="ml-auto shrink-0 font-mono text-[9px] tracking-wider text-dimmed uppercase">{{ extension(document) }}</span>
            </button>
          </li>
        </ul>
      </section>

      <!-- Full-text matches, shown while a filter is typed -->
      <section v-if="!collapsed && filter.trim().length >= 2" class="mt-2 border-t border-default pt-3">
        <h3 class="flex items-center gap-1.5 px-1 py-1 font-mono text-[10px] tracking-[0.15em] text-dimmed uppercase">
          <UIcon name="i-lucide-text-search" class="size-3" aria-hidden="true" />
          In content
        </h3>
        <p v-if="searching" class="flex items-center gap-2 px-1 py-2 text-xs text-muted">
          <UIcon name="i-lucide-loader-circle" class="size-3 animate-spin" aria-hidden="true" />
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
