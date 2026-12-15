<script setup lang="ts">
import { ref, watch } from 'vue'
import type { ContentHistoryEntry } from '../composables/useContentDashboardApi'
import {
  contentDashboardErrorMessage,
  useContentDashboardApi,
} from '../composables/useContentDashboardApi'

const props = defineProps<{ path: string }>()
const emit = defineEmits<{ restore: [content: string, commit: string] }>()

const api = useContentDashboardApi()
const loading = ref(false)
const history = ref<ContentHistoryEntry[] | null>([])
const error = ref('')
const selected = ref<ContentHistoryEntry | null>(null)
const revision = ref<string | null>(null)
const loadingRevision = ref(false)

async function load() {
  loading.value = true
  error.value = ''
  try {
    history.value = (await api.getHistory(props.path)).history
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  } finally {
    loading.value = false
  }
}

watch(
  () => props.path,
  () => {
    selected.value = null
    revision.value = null
    void load()
  },
  { immediate: true },
)

async function view(entry: ContentHistoryEntry) {
  selected.value = entry
  revision.value = null
  loadingRevision.value = true
  error.value = ''
  try {
    revision.value = (await api.getRevision(props.path, entry.commit)).content
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  } finally {
    loadingRevision.value = false
  }
}

function restore() {
  if (revision.value === null || !selected.value) return
  emit('restore', revision.value, selected.value.commit)
}
</script>

<template>
  <div class="p-5">
    <UAlert v-if="error" color="error" variant="soft" icon="i-lucide-triangle-alert" :title="error" />

    <p v-else-if="loading" class="flex items-center gap-2 text-sm text-muted">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" aria-hidden="true" />
      Reading Git history…
    </p>

    <p v-else-if="history === null" class="text-sm text-muted">
      The content directory is not inside a Git repository, so there is no history.
    </p>

    <p v-else-if="history.length === 0" class="text-sm text-muted">
      No commits touch this file yet.
    </p>

    <template v-else>
      <ol class="divide-y divide-default rounded-lg border border-default">
        <li v-for="entry in history" :key="entry.commit">
          <button
            type="button"
            class="flex w-full items-baseline gap-3 px-3 py-2 text-left transition-colors hover:bg-elevated"
            :class="selected?.commit === entry.commit ? 'bg-elevated' : ''"
            @click="view(entry)"
          >
            <span class="font-mono text-xs text-muted">{{ entry.commit }}</span>
            <span class="min-w-0 flex-1 truncate text-sm text-default">{{ entry.message }}</span>
            <span class="shrink-0 text-xs text-dimmed">{{ entry.date.slice(0, 10) }}</span>
          </button>
        </li>
      </ol>

      <div v-if="selected" class="mt-4">
        <div class="mb-2 flex items-center justify-between gap-2">
          <p class="font-mono text-xs text-muted">{{ selected.commit }} · {{ selected.author }}</p>
          <UButton icon="i-lucide-rotate-ccw" label="Restore this version" size="xs" color="warning" variant="outline" :disabled="revision === null" @click="restore" />
        </div>
        <p v-if="loadingRevision" class="text-sm text-muted">Loading revision…</p>
        <pre v-else-if="revision !== null" class="max-h-[50dvh] overflow-auto rounded-md border border-default bg-elevated p-3 font-mono text-xs whitespace-pre-wrap">{{ revision }}</pre>
      </div>
    </template>
  </div>
</template>
