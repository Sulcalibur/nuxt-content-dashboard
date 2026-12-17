<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import type { DropdownMenuItem } from '@nuxt/ui'
import {
  formatBytes,
  useContentDashboardApi,
  type ContentMediaDestination,
  type ContentMediaFile,
} from '../composables/useContentDashboardApi'
import {
  assetIcon,
  assetMarkdown,
  fileExtension,
  fileName,
  isImagePath,
} from '../utils/assets'

const props = defineProps<{
  mode: 'page' | 'picker'
  files: ContentMediaFile[]
  directories: string[]
  destinations: ContentMediaDestination[]
  destination: string
  currentDir: string
  maxSize: number
  truncated?: boolean
  pending?: boolean
  creatingFolder?: boolean
  error?: string
  canInsert?: boolean
  picking?: boolean
  copiedUrl?: string
  hasStorageSettings?: boolean
}>()

const emit = defineEmits<{
  'update:currentDir': [dir: string]
  'select-destination': [id: string]
  'create-folder': [directory: string]
  'rename-folder': [payload: { from: string; to: string }]
  'delete-folder': [directory: string]
  'move-file': [payload: { path: string; directory: string }]
  upload: [payload: { files: File[]; insertAfter: boolean; directory?: string }]
  insert: [file: ContentMediaFile]
  'copy-url': [file: ContentMediaFile]
  delete: [file: ContentMediaFile]
  'open-storage-settings': []
  'open-document': [path: string]
}>()

const api = useContentDashboardApi()
const MEDIA_DRAG_MIME = 'application/x-nuxt-content-dashboard-media'

const search = ref('')
const dragDepth = ref(0)
const draggingMediaPath = ref<string | null>(null)
const dropTargetDir = ref<string | null>(null)
const newFolderOpen = ref(false)
const newFolderName = ref('')
const renamingFolderFrom = ref<string | null>(null)
const renamingFolderTo = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const insertInput = ref<HTMLInputElement | null>(null)

const detailOpen = ref(false)
const detailFile = ref<ContentMediaFile | null>(null)
const detailRefs = ref<string[]>([])
const detailRefsLoading = ref(false)
const copiedMarkdown = ref(false)
let copiedMdTimer: ReturnType<typeof setTimeout> | undefined
onScopeDispose(() => clearTimeout(copiedMdTimer))

const dragOver = computed(() => dragDepth.value > 0)

watch(
  () => props.destination,
  () => {
    search.value = ''
    dragDepth.value = 0
    draggingMediaPath.value = null
    dropTargetDir.value = null
    newFolderOpen.value = false
    newFolderName.value = ''
    renamingFolderFrom.value = null
    renamingFolderTo.value = ''
    detailOpen.value = false
    detailFile.value = null
  },
)

watch(
  () => props.files,
  (list) => {
    if (!detailFile.value) return
    const updated = list.find((entry) => entry.path === detailFile.value?.path)
    if (updated) {
      detailFile.value = updated
    } else {
      detailOpen.value = false
      detailFile.value = null
    }
  },
)

function destinationIcon(destination: ContentMediaDestination): string {
  if (destination.driver === 'local') return 'i-lucide-hard-drive'
  if (/r2|cloudflare/i.test(`${destination.id} ${destination.label}`)) {
    return 'i-lucide-cloud'
  }
  return 'i-lucide-database'
}

const activeDestination = computed(
  () =>
    props.destinations.find((entry) => entry.id === props.destination) ??
    props.destinations.find((entry) => entry.default) ??
    null,
)

function parentDirOf(path: string): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

/** Sorted deduplicated list of all directories (including implicit ones from file paths). */
const allFolders = computed(() => {
  const set = new Set<string>()
  const addAncestors = (dir: string) => {
    const parts = dir.split('/').filter(Boolean)
    for (let i = 1; i <= parts.length; i++) {
      set.add(parts.slice(0, i).join('/'))
    }
  }
  for (const dir of props.directories) addAncestors(dir)
  for (const file of props.files) {
    const parent = parentDirOf(file.path)
    if (parent) addAncestors(parent)
  }
  return [...set].sort((a, b) => a.localeCompare(b))
})

function folderFileCount(folder: string): number {
  const prefix = `${folder}/`
  return props.files.filter((file) => file.path.startsWith(prefix)).length
}

interface FolderEntry {
  path: string
  name: string
  depth: number
  count: number
}

const sidebarFolders = computed<FolderEntry[]>(() =>
  allFolders.value.map((dir) => {
    const parts = dir.split('/')
    return {
      path: dir,
      name: parts.at(-1) ?? dir,
      depth: parts.length - 1,
      count: folderFileCount(dir),
    }
  }),
)

const isSearching = computed(() => search.value.trim().length > 0)

/** Immediate subfolders of `currentDir` when not searching. */
const visibleSubfolders = computed<FolderEntry[]>(() => {
  if (isSearching.value) return []
  const prefix = props.currentDir ? `${props.currentDir}/` : ''
  return allFolders.value
    .filter((dir) => {
      if (!prefix) return !dir.includes('/')
      if (!dir.startsWith(prefix)) return false
      return !dir.slice(prefix.length).includes('/')
    })
    .map((dir) => ({
      path: dir,
      name: dir.slice(prefix.length),
      depth: 0,
      count: folderFileCount(dir),
    }))
})

/** Files matching search globally, or files inside `currentDir` when browsing. */
const visibleFiles = computed(() => {
  const needle = search.value.trim().toLowerCase()
  if (needle) {
    return props.files.filter((file) => file.path.toLowerCase().includes(needle))
  }
  return props.files.filter((file) => parentDirOf(file.path) === props.currentDir)
})

const breadcrumbs = computed(() => {
  const items: Array<{ label: string; path: string }> = [
    { label: 'All files', path: '' },
  ]
  const parts = props.currentDir.split('/').filter(Boolean)
  for (let index = 0; index < parts.length; index++) {
    items.push({
      label: parts[index]!,
      path: parts.slice(0, index + 1).join('/'),
    })
  }
  return items
})

const countLabel = computed(() => {
  const noun = (count: number, word: string) =>
    `${count} ${count === 1 ? word : `${word}s`}`
  if (isSearching.value) {
    return `${visibleFiles.value.length} of ${noun(props.files.length, 'file')}`
  }
  const parts: string[] = []
  if (visibleSubfolders.value.length) {
    parts.push(noun(visibleSubfolders.value.length, 'folder'))
  }
  parts.push(noun(visibleFiles.value.length, 'file'))
  return parts.join(' · ')
})

const targetLabel = computed(() => {
  const base = activeDestination.value?.label ?? 'Server'
  return props.currentDir ? `${base} / ${props.currentDir}` : base
})

function enterFolder(dir: string) {
  search.value = ''
  emit('update:currentDir', dir)
}

function slugifyFolderInput(raw: string): string {
  return raw
    .split(/[\\/]+/)
    .map((segment) =>
      segment
        .trim()
        .normalize('NFKD')
        .replace(/[\u0300-\u036F]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80)
        .replace(/-+$/, ''),
    )
    .filter(Boolean)
    .join('/')
}

const newFolderSlug = computed(() => slugifyFolderInput(newFolderName.value))
const renameFolderSlug = computed(() => slugifyFolderInput(renamingFolderTo.value))

function submitNewFolder() {
  if (!newFolderSlug.value) return
  const full = [props.currentDir, newFolderSlug.value].filter(Boolean).join('/')
  emit('create-folder', full)
  newFolderName.value = ''
  newFolderOpen.value = false
}

function startRenameFolder(folderPath: string) {
  newFolderOpen.value = false
  renamingFolderFrom.value = folderPath
  renamingFolderTo.value = folderPath
}

function submitRenameFolder() {
  if (!renamingFolderFrom.value || !renameFolderSlug.value) return
  emit('rename-folder', {
    from: renamingFolderFrom.value,
    to: renameFolderSlug.value,
  })
  renamingFolderFrom.value = null
  renamingFolderTo.value = ''
}

function folderMenuItems(folder: FolderEntry): DropdownMenuItem[][] {
  return [
    [
      {
        label: 'Rename folder',
        icon: 'i-lucide-pencil',
        onSelect: () => startRenameFolder(folder.path),
      },
      {
        label: folder.count > 0 ? 'Delete folder (not empty)' : 'Delete folder',
        icon: 'i-lucide-trash-2',
        color: 'error',
        disabled: folder.count > 0,
        onSelect: () => emit('delete-folder', folder.path),
      },
    ],
  ]
}

async function openAssetDetail(file: ContentMediaFile) {
  detailFile.value = file
  detailRefs.value = []
  detailOpen.value = true
  detailRefsLoading.value = true
  try {
    detailRefs.value = (await api.mediaReferences(file.url, file.path)).references
  } catch {
    detailRefs.value = []
  } finally {
    detailRefsLoading.value = false
  }
}

function onTileClick(file: ContentMediaFile) {
  if (props.mode === 'picker') {
    emit('insert', file)
    return
  }
  void openAssetDetail(file)
}

const detailMarkdown = computed(() =>
  detailFile.value ? assetMarkdown(detailFile.value).text : '',
)

async function copyDetailMarkdown() {
  if (!detailMarkdown.value) return
  try {
    await navigator.clipboard.writeText(detailMarkdown.value)
    copiedMarkdown.value = true
    clearTimeout(copiedMdTimer)
    copiedMdTimer = setTimeout(() => {
      copiedMarkdown.value = false
    }, 2000)
  } catch {
    copiedMarkdown.value = false
  }
}

function openReferencingDocument(docPath: string) {
  detailOpen.value = false
  emit('open-document', docPath)
}

function isExternalFileDrag(event: DragEvent): boolean {
  const types = event.dataTransfer?.types
  if (!types) return false
  return types.includes('Files') && !types.includes(MEDIA_DRAG_MIME)
}

function isMediaDrag(event: DragEvent): boolean {
  const types = event.dataTransfer?.types
  return Boolean(draggingMediaPath.value || types?.includes(MEDIA_DRAG_MIME))
}

function onPicked(event: Event, insertAfter: boolean) {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  if (files.length) emit('upload', { files, insertAfter, directory: props.currentDir })
}

function onAreaDragEnter(event: DragEvent) {
  if (!isExternalFileDrag(event)) return
  dragDepth.value++
}

function onAreaDragOver(event: DragEvent) {
  if (isExternalFileDrag(event) && event.dataTransfer) {
    event.dataTransfer.dropEffect = 'copy'
  }
}

function onAreaDragLeave(event: DragEvent) {
  if (!isExternalFileDrag(event)) return
  dragDepth.value = Math.max(0, dragDepth.value - 1)
}

function onAreaDrop(event: DragEvent) {
  dragDepth.value = 0
  dropTargetDir.value = null
  if (!isExternalFileDrag(event)) return
  const files = [...(event.dataTransfer?.files ?? [])]
  if (files.length) emit('upload', { files, insertAfter: false, directory: props.currentDir })
}

function onFileDragStart(event: DragEvent, file: ContentMediaFile) {
  draggingMediaPath.value = file.path
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(MEDIA_DRAG_MIME, file.path)
    event.dataTransfer.setData('text/plain', file.url)
  }
}

function onFileDragEnd() {
  draggingMediaPath.value = null
  dropTargetDir.value = null
}

function canDropOnFolder(event: DragEvent, targetDir: string): boolean {
  if (isExternalFileDrag(event)) return true
  if (!isMediaDrag(event)) return false
  if (draggingMediaPath.value) {
    return parentDirOf(draggingMediaPath.value) !== targetDir
  }
  return true
}

function onFolderDragOver(event: DragEvent, targetDir: string) {
  if (!canDropOnFolder(event, targetDir)) return
  dropTargetDir.value = targetDir
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = isExternalFileDrag(event) ? 'copy' : 'move'
  }
}

function onFolderDragLeave(targetDir: string) {
  if (dropTargetDir.value === targetDir) {
    dropTargetDir.value = null
  }
}

function onFolderDrop(event: DragEvent, targetDir: string) {
  dragDepth.value = 0
  dropTargetDir.value = null
  const droppedPath =
    event.dataTransfer?.getData(MEDIA_DRAG_MIME) || draggingMediaPath.value
  draggingMediaPath.value = null

  if (droppedPath) {
    if (parentDirOf(droppedPath) !== targetDir) {
      emit('move-file', { path: droppedPath, directory: targetDir })
    }
    return
  }

  const files = [...(event.dataTransfer?.files ?? [])]
  if (files.length) {
    emit('upload', { files, insertAfter: false, directory: targetDir })
  }
}
</script>

<template>
  <div :class="mode === 'page' ? 'flex h-full min-h-0 flex-1' : 'space-y-3'">
    <!-- Folder sidebar in full-page workspace mode -->
    <aside
      v-if="mode === 'page'"
      class="hidden w-56 shrink-0 flex-col border-r border-default bg-elevated/20 p-3 md:flex"
      aria-label="Media folders"
    >
      <div class="mb-2 flex items-center justify-between gap-1 px-1">
        <p class="text-xs font-medium text-dimmed">
          Folders
        </p>
        <UTooltip text="New folder">
          <UButton
            icon="i-lucide-folder-plus"
            size="xs"
            color="neutral"
            variant="ghost"
            aria-label="New folder"
            @click="newFolderOpen = true"
          />
        </UTooltip>
      </div>

      <ul class="min-h-0 flex-1 space-y-0.5 overflow-auto">
        <li>
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-md py-1.5 px-2.5 text-left text-xs whitespace-nowrap transition-colors"
            :class="[
              currentDir === ''
                ? 'bg-elevated font-medium text-highlighted'
                : 'text-muted hover:bg-elevated/60 hover:text-default',
              dropTargetDir === '' ? 'bg-primary/10 ring-2 ring-primary' : '',
            ]"
            @click="enterFolder('')"
            @dragover.prevent="onFolderDragOver($event, '')"
            @dragleave="onFolderDragLeave('')"
            @drop.prevent.stop="onFolderDrop($event, '')"
          >
            <UIcon
              name="i-lucide-images"
              class="size-3.5 shrink-0"
              :class="currentDir === '' ? 'text-primary' : ''"
              aria-hidden="true"
            />
            <span class="truncate">All files</span>
            <span class="ml-auto text-[11px] text-dimmed tabular-nums">{{ files.length }}</span>
          </button>
        </li>

        <li v-for="folder in sidebarFolders" :key="folder.path" class="group flex items-center gap-0.5">
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-2 rounded-md py-1.5 pr-2 text-left text-xs whitespace-nowrap transition-colors"
            :class="[
              currentDir === folder.path
                ? 'bg-elevated font-medium text-highlighted'
                : 'text-muted hover:bg-elevated/60 hover:text-default',
              dropTargetDir === folder.path ? 'bg-primary/10 ring-2 ring-primary' : '',
            ]"
            :style="{ paddingLeft: `${10 + folder.depth * 14}px` }"
            :title="folder.path"
            @click="enterFolder(folder.path)"
            @dragover.prevent="onFolderDragOver($event, folder.path)"
            @dragleave="onFolderDragLeave(folder.path)"
            @drop.prevent.stop="onFolderDrop($event, folder.path)"
          >
            <UIcon
              :name="currentDir === folder.path ? 'i-lucide-folder-open' : 'i-lucide-folder'"
              class="size-3.5 shrink-0"
              :class="currentDir === folder.path ? 'text-primary' : ''"
              aria-hidden="true"
            />
            <span class="truncate">{{ folder.name }}</span>
            <span class="ml-auto text-[11px] text-dimmed tabular-nums">{{ folder.count }}</span>
          </button>
          <UDropdownMenu :items="folderMenuItems(folder)" :content="{ align: 'end' }">
            <UButton
              icon="i-lucide-ellipsis"
              size="xs"
              color="neutral"
              variant="ghost"
              class="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              :aria-label="`Folder actions for ${folder.path}`"
            />
          </UDropdownMenu>
        </li>
      </ul>
    </aside>

    <!-- Main asset browser -->
    <div
      :class="mode === 'page'
        ? 'relative min-w-0 flex-1 space-y-4 overflow-auto p-5 lg:p-6'
        : 'relative space-y-3'"
      @dragenter.prevent="onAreaDragEnter"
      @dragover.prevent="onAreaDragOver"
      @dragleave.prevent="onAreaDragLeave"
      @drop.prevent="onAreaDrop"
    >
      <div
        v-if="dragOver && dropTargetDir === null"
        class="pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary bg-default/85 backdrop-blur-xs"
      >
        <UIcon name="i-lucide-cloud-upload" class="size-8 text-primary" aria-hidden="true" />
        <p class="text-sm font-medium text-highlighted">
          Drop files to upload to {{ targetLabel }}
        </p>
      </div>
      <!-- Storage destination switcher -->
      <div
        v-if="destinations.length > 1 || (mode === 'page' && hasStorageSettings)"
        class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-default bg-elevated/40 p-2"
      >
        <div v-if="destinations.length > 1" class="flex flex-wrap items-center gap-1.5">
          <span class="px-1.5 text-[11px] font-medium text-dimmed">Storage</span>
          <UFieldGroup size="xs">
            <UButton
              v-for="dest in destinations"
              :key="dest.id"
              :icon="destinationIcon(dest)"
              :label="dest.default ? `${dest.label} (default)` : dest.label"
              size="xs"
              :color="destination === dest.id ? 'primary' : 'neutral'"
              :variant="destination === dest.id ? 'soft' : 'outline'"
              :aria-pressed="destination === dest.id"
              @click="emit('select-destination', dest.id)"
            />
          </UFieldGroup>
        </div>

        <div class="ms-auto flex items-center gap-2">
          <span v-if="activeDestination" class="text-[11px] text-dimmed">
            {{ activeDestination.driver === 'local' ? 'Saved on server (committed to Git)' : 'External object storage (CDN URL)' }}
          </span>
          <UButton
            v-if="mode === 'page' && hasStorageSettings"
            icon="i-lucide-sliders-horizontal"
            label="Storage settings"
            size="xs"
            color="neutral"
            variant="ghost"
            @click="emit('open-storage-settings')"
          />
        </div>
      </div>

      <UAlert
        v-if="error"
        color="error"
        variant="soft"
        icon="i-lucide-triangle-alert"
        :title="error"
        class="[overflow-wrap:anywhere]"
      />

      <!-- Action bar -->
      <div class="flex flex-wrap items-center gap-2">
        <input ref="fileInput" type="file" multiple class="hidden" @change="(event) => onPicked(event, false)">
        <input ref="insertInput" type="file" class="hidden" @change="(event) => onPicked(event, true)">

        <UButton
          v-if="mode === 'picker' && canInsert"
          icon="i-lucide-image-plus"
          :label="picking ? 'Upload & use' : 'Upload & insert'"
          size="sm"
          :loading="pending"
          @click="insertInput?.click()"
        />
        <UButton
          icon="i-lucide-upload"
          label="Upload files"
          size="sm"
          :color="mode === 'picker' && canInsert ? 'neutral' : 'primary'"
          :variant="mode === 'picker' && canInsert ? 'outline' : 'solid'"
          :loading="pending"
          @click="fileInput?.click()"
        />
        <UButton
          icon="i-lucide-folder-plus"
          label="New folder"
          size="sm"
          color="neutral"
          variant="outline"
          :aria-expanded="newFolderOpen"
          @click="newFolderOpen = !newFolderOpen"
        />
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Filter files…"
          size="sm"
          class="ms-auto w-48"
          aria-label="Filter media files"
          autocomplete="off"
        />
      </div>

      <!-- Inline new folder form -->
      <form
        v-if="newFolderOpen"
        class="flex flex-wrap items-center gap-2 rounded-lg border border-default bg-elevated/40 p-2.5"
        @submit.prevent="submitNewFolder"
      >
        <UIcon name="i-lucide-folder-plus" class="size-4 shrink-0 text-muted" aria-hidden="true" />
        <span v-if="currentDir" class="font-mono text-xs text-dimmed">{{ currentDir }}/</span>
        <UInput
          v-model="newFolderName"
          placeholder="Folder name (e.g. blog or 2026/hero)"
          size="sm"
          class="min-w-48 flex-1"
          aria-label="New folder name"
          autocomplete="off"
          autofocus
        />
        <span
          v-if="newFolderSlug && newFolderSlug !== newFolderName.trim().replace(/^\/+|\/+$/g, '')"
          class="font-mono text-[11px] text-dimmed"
        >
          → {{ currentDir ? `${currentDir}/${newFolderSlug}` : newFolderSlug }}
        </span>
        <UButton
          type="submit"
          label="Create"
          size="sm"
          :loading="creatingFolder"
          :disabled="!newFolderSlug"
        />
        <UButton
          label="Cancel"
          size="sm"
          color="neutral"
          variant="ghost"
          @click="newFolderOpen = false; newFolderName = ''"
        />
      </form>

      <!-- Inline rename folder form -->
      <form
        v-if="renamingFolderFrom"
        class="flex flex-wrap items-center gap-2 rounded-lg border border-default bg-elevated/40 p-2.5"
        @submit.prevent="submitRenameFolder"
      >
        <UIcon name="i-lucide-pencil" class="size-4 shrink-0 text-muted" aria-hidden="true" />
        <span class="text-xs text-muted">Rename <span class="font-mono text-default">{{ renamingFolderFrom }}</span></span>
        <UInput
          v-model="renamingFolderTo"
          placeholder="New folder path (e.g. blog-assets)"
          size="sm"
          class="min-w-48 flex-1"
          aria-label="New folder path"
          autocomplete="off"
          autofocus
        />
        <span
          v-if="renameFolderSlug && renameFolderSlug !== renamingFolderFrom"
          class="font-mono text-[11px] text-dimmed"
        >
          → {{ renameFolderSlug }}
        </span>
        <UButton
          type="submit"
          label="Rename"
          size="sm"
          :disabled="!renameFolderSlug || renameFolderSlug === renamingFolderFrom"
        />
        <UButton
          label="Cancel"
          size="sm"
          color="neutral"
          variant="ghost"
          @click="renamingFolderFrom = null; renamingFolderTo = ''"
        />
      </form>

      <!-- Breadcrumbs + item count -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <nav aria-label="Media folder path" class="flex flex-wrap items-center gap-1 text-xs">
          <template v-for="(crumb, index) in breadcrumbs" :key="crumb.path">
            <UIcon
              v-if="index > 0"
              name="i-lucide-chevron-right"
              class="size-3.5 text-dimmed"
              aria-hidden="true"
            />
            <button
              type="button"
              class="rounded px-1.5 py-0.5 transition-colors"
              :class="[
                index === breadcrumbs.length - 1
                  ? 'font-medium text-highlighted'
                  : 'text-muted hover:bg-elevated hover:text-default',
                dropTargetDir === crumb.path ? 'bg-primary/10 ring-2 ring-primary' : '',
              ]"
              @click="enterFolder(crumb.path)"
              @dragover.prevent="onFolderDragOver($event, crumb.path)"
              @dragleave="onFolderDragLeave(crumb.path)"
              @drop.prevent.stop="onFolderDrop($event, crumb.path)"
            >
              {{ crumb.label }}
            </button>
          </template>
        </nav>
        <span class="text-[11px] text-dimmed tabular-nums">
          {{ countLabel }}
        </span>
      </div>

      <!-- Dropzone hint -->
      <div
        class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-xs transition-colors"
        :class="dragOver ? 'border-primary bg-primary/5 text-highlighted' : 'border-default text-muted'"
      >
        <span class="flex items-center gap-2">
          <UIcon name="i-lucide-cloud-upload" class="size-3.5 shrink-0" aria-hidden="true" />
          <span>Drop images or files anywhere here to upload to <strong>{{ targetLabel }}</strong>, or drag files onto a folder to move them<template v-if="maxSize"> · up to {{ formatBytes(maxSize) }} each</template>.</span>
        </span>
      </div>

      <!-- Asset grid / states -->
      <p v-if="pending" class="flex items-center gap-2 py-6 text-sm text-muted">
        <UIcon name="i-lucide-loader-circle" class="size-4 motion-safe:animate-spin" aria-hidden="true" />
        Loading media…
      </p>

      <div
        v-else-if="!visibleSubfolders.length && !visibleFiles.length"
        class="flex flex-col items-center gap-2 rounded-lg border border-dashed border-default py-12 text-center"
      >
        <UIcon :name="currentDir ? 'i-lucide-folder-open' : 'i-lucide-image-plus'" class="size-8 text-dimmed" aria-hidden="true" />
        <p class="text-sm font-medium text-highlighted">
          <template v-if="isSearching">No files match “{{ search }}”.</template>
          <template v-else-if="currentDir">This folder is empty</template>
          <template v-else>No media files here yet</template>
        </p>
        <p class="text-xs text-muted">
          <template v-if="isSearching">Try another search term or clear the filter.</template>
          <template v-else-if="currentDir">Upload files or create a subfolder inside {{ currentDir }}.</template>
          <template v-else>Upload files, create folders, or drag images here to organise your media.</template>
        </p>
      </div>

      <ul
        v-else
        :class="mode === 'page'
          ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
          : 'grid max-h-[48dvh] grid-cols-2 gap-3 overflow-auto pe-1 sm:grid-cols-3 lg:grid-cols-4'"
      >
        <!-- Subfolder tiles -->
        <li
          v-for="folder in visibleSubfolders"
          :key="`dir:${folder.path}`"
          class="group relative overflow-hidden rounded-lg border transition-colors"
          :class="dropTargetDir === folder.path
            ? 'border-primary bg-primary/10 ring-2 ring-primary'
            : 'border-default bg-elevated/30 hover:border-muted hover:bg-elevated/60'"
          @dragover.prevent="onFolderDragOver($event, folder.path)"
          @dragleave="onFolderDragLeave(folder.path)"
          @drop.prevent.stop="onFolderDrop($event, folder.path)"
        >
          <button
            type="button"
            class="flex size-full flex-col items-start justify-between gap-3 p-3.5 text-left"
            @click="enterFolder(folder.path)"
          >
            <div class="flex w-full items-center justify-between gap-2">
              <div class="grid size-9 place-items-center rounded-lg border border-default bg-default text-primary">
                <UIcon name="i-lucide-folder" class="size-4.5" aria-hidden="true" />
              </div>
              <span class="pr-6 text-[11px] whitespace-nowrap text-dimmed tabular-nums">
                {{ folder.count }} {{ folder.count === 1 ? 'file' : 'files' }}
              </span>
            </div>
            <div class="w-full min-w-0">
              <p class="truncate text-sm font-medium text-highlighted">{{ folder.name }}</p>
              <p class="truncate font-mono text-[10px] text-dimmed">{{ folder.path }}</p>
            </div>
          </button>
          <div class="absolute top-2.5 right-2">
            <UDropdownMenu :items="folderMenuItems(folder)" :content="{ align: 'end' }">
              <UButton
                icon="i-lucide-ellipsis"
                size="xs"
                color="neutral"
                variant="ghost"
                :aria-label="`Folder actions for ${folder.path}`"
                @click.stop
              />
            </UDropdownMenu>
          </div>
        </li>

        <!-- File tiles -->
        <li
          v-for="file in visibleFiles"
          :key="file.path"
          draggable="true"
          class="group flex cursor-grab flex-col overflow-hidden rounded-lg border border-default bg-default transition-opacity active:cursor-grabbing"
          :class="draggingMediaPath === file.path ? 'opacity-50' : ''"
          @dragstart="onFileDragStart($event, file)"
          @dragend="onFileDragEnd"
        >
          <button
            type="button"
            class="relative block aspect-[4/3] w-full overflow-hidden bg-elevated text-muted disabled:cursor-not-allowed disabled:opacity-60"
            :aria-label="mode === 'picker'
              ? `${picking ? 'Use' : 'Insert'} ${fileName(file.path)}`
              : `Inspect ${fileName(file.path)}`"
            :disabled="mode === 'picker' ? !canInsert : undefined"
            :title="file.path"
            @click="onTileClick(file)"
          >
            <img v-if="isImagePath(file.path)" :src="file.url" alt="" loading="lazy" class="size-full object-cover">
            <span v-else class="flex size-full flex-col items-center justify-center gap-1.5">
              <UIcon :name="assetIcon(file.path)" class="size-8" aria-hidden="true" />
              <span class="font-mono text-[11px] text-dimmed lowercase">{{ fileExtension(file.path) || 'file' }}</span>
            </span>
            <span
              v-if="mode === 'picker' ? canInsert : true"
              class="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-inverted/80 px-2 py-1 text-[11px] font-medium text-inverted opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
            >
              <UIcon
                :name="mode === 'picker' ? (picking ? 'i-lucide-corner-down-left' : 'i-lucide-plus') : 'i-lucide-eye'"
                class="size-3"
                aria-hidden="true"
              />
              {{ mode === 'picker' ? (picking ? 'Use' : 'Insert into post') : 'Details' }}
            </span>
          </button>

          <div class="flex items-center gap-0.5 px-2 py-1.5">
            <div class="min-w-0 flex-1">
              <p class="truncate font-mono text-[11px]" :title="file.path">{{ fileName(file.path) }}</p>
              <p class="truncate text-[10px] text-dimmed">
                <template v-if="file.path.includes('/')">{{ parentDirOf(file.path) }} · </template>{{ formatBytes(file.size) }}
              </p>
            </div>
            <UPopover v-if="allFolders.length || file.path.includes('/')" :content="{ align: 'end', sideOffset: 4 }">
              <UTooltip text="Move to folder">
                <UButton
                  icon="i-lucide-folder-input"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  :aria-label="`Move ${file.path} to folder`"
                />
              </UTooltip>
              <template #content="{ close }">
                <div class="w-48 space-y-0.5 p-1.5">
                  <p class="px-2 py-1 text-[11px] font-medium text-dimmed">
                    Move to folder
                  </p>
                  <button
                    type="button"
                    class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors"
                    :class="parentDirOf(file.path) === ''
                      ? 'bg-elevated font-medium text-highlighted'
                      : 'text-default hover:bg-elevated/70'"
                    :disabled="parentDirOf(file.path) === ''"
                    @click="emit('move-file', { path: file.path, directory: '' }); close()"
                  >
                    <UIcon name="i-lucide-images" class="size-3.5 shrink-0 text-dimmed" aria-hidden="true" />
                    <span class="truncate">All files (root)</span>
                    <UIcon v-if="parentDirOf(file.path) === ''" name="i-lucide-check" class="ml-auto size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  </button>
                  <button
                    v-for="folder in allFolders"
                    :key="folder"
                    type="button"
                    class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors"
                    :class="parentDirOf(file.path) === folder
                      ? 'bg-elevated font-medium text-highlighted'
                      : 'text-default hover:bg-elevated/70'"
                    :disabled="parentDirOf(file.path) === folder"
                    @click="emit('move-file', { path: file.path, directory: folder }); close()"
                  >
                    <UIcon name="i-lucide-folder" class="size-3.5 shrink-0 text-dimmed" aria-hidden="true" />
                    <span class="truncate">{{ folder }}</span>
                    <UIcon v-if="parentDirOf(file.path) === folder" name="i-lucide-check" class="ml-auto size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  </button>
                </div>
              </template>
            </UPopover>
            <UTooltip :text="copiedUrl === file.url ? 'Copied URL' : 'Copy URL'">
              <UButton
                :icon="copiedUrl === file.url ? 'i-lucide-check' : 'i-lucide-link'"
                size="xs"
                :color="copiedUrl === file.url ? 'success' : 'neutral'"
                variant="ghost"
                :aria-label="`Copy URL for ${file.path}`"
                @click="emit('copy-url', file)"
              />
            </UTooltip>
            <UTooltip text="Delete file">
              <UButton
                icon="i-lucide-trash-2"
                size="xs"
                color="error"
                variant="ghost"
                :aria-label="`Delete ${file.path}`"
                @click="emit('delete', file)"
              />
            </UTooltip>
          </div>
        </li>
      </ul>

      <p v-if="truncated" class="text-xs text-muted">Only the first 10,000 files are listed.</p>
    </div>

    <!-- Asset detail inspector slideover -->
    <USlideover
      v-model:open="detailOpen"
      :title="detailFile ? fileName(detailFile.path) : 'Asset details'"
      :description="detailFile?.path"
    >
      <template #body>
        <div v-if="detailFile" class="space-y-5">
          <div class="flex min-h-36 items-center justify-center overflow-hidden rounded-lg border border-default bg-elevated/50 p-3">
            <img
              v-if="isImagePath(detailFile.path)"
              :src="detailFile.url"
              :alt="fileName(detailFile.path)"
              class="max-h-60 w-auto max-w-full rounded object-contain"
            >
            <div v-else class="flex flex-col items-center gap-2 py-8 text-muted">
              <UIcon :name="assetIcon(detailFile.path)" class="size-10" aria-hidden="true" />
              <span class="font-mono text-xs text-dimmed lowercase">{{ fileExtension(detailFile.path) || 'file' }}</span>
            </div>
          </div>

          <dl class="grid grid-cols-2 gap-3 rounded-lg border border-default bg-elevated/30 p-3 text-xs">
            <div>
              <dt class="text-[11px] font-medium text-dimmed">Size</dt>
              <dd class="mt-0.5 font-medium text-default tabular-nums">{{ formatBytes(detailFile.size) }}</dd>
            </div>
            <div>
              <dt class="text-[11px] font-medium text-dimmed">Folder</dt>
              <dd class="mt-0.5 truncate font-mono text-default">{{ parentDirOf(detailFile.path) || 'All files (root)' }}</dd>
            </div>
            <div v-if="detailFile.modified" class="col-span-2">
              <dt class="text-[11px] font-medium text-dimmed">Modified</dt>
              <dd class="mt-0.5 text-default tabular-nums">{{ new Date(detailFile.modified).toLocaleString() }}</dd>
            </div>
          </dl>

          <UFormField label="Public URL">
            <UFieldGroup class="w-full">
              <UInput :model-value="detailFile.url" readonly class="w-full font-mono text-xs" />
              <UButton
                :icon="copiedUrl === detailFile.url ? 'i-lucide-check' : 'i-lucide-copy'"
                :color="copiedUrl === detailFile.url ? 'success' : 'neutral'"
                variant="outline"
                aria-label="Copy URL"
                @click="emit('copy-url', detailFile)"
              />
            </UFieldGroup>
          </UFormField>

          <UFormField label="Markdown snippet">
            <UFieldGroup class="w-full">
              <UInput :model-value="detailMarkdown" readonly class="w-full font-mono text-xs" />
              <UButton
                :icon="copiedMarkdown ? 'i-lucide-check' : 'i-lucide-copy'"
                :color="copiedMarkdown ? 'success' : 'neutral'"
                variant="outline"
                aria-label="Copy Markdown"
                @click="copyDetailMarkdown"
              />
            </UFieldGroup>
          </UFormField>

          <div v-if="allFolders.length || detailFile.path.includes('/')" class="space-y-1.5">
            <p class="text-[11px] font-medium text-dimmed">Move to folder</p>
            <div class="flex flex-wrap gap-1.5">
              <UButton
                label="All files (root)"
                size="xs"
                :color="parentDirOf(detailFile.path) === '' ? 'primary' : 'neutral'"
                :variant="parentDirOf(detailFile.path) === '' ? 'soft' : 'outline'"
                :disabled="parentDirOf(detailFile.path) === ''"
                @click="emit('move-file', { path: detailFile.path, directory: '' })"
              />
              <UButton
                v-for="folder in allFolders"
                :key="folder"
                icon="i-lucide-folder"
                :label="folder"
                size="xs"
                :color="parentDirOf(detailFile.path) === folder ? 'primary' : 'neutral'"
                :variant="parentDirOf(detailFile.path) === folder ? 'soft' : 'outline'"
                :disabled="parentDirOf(detailFile.path) === folder"
                @click="emit('move-file', { path: detailFile.path, directory: folder })"
              />
            </div>
          </div>

          <div class="space-y-2 border-t border-default pt-4">
            <p class="text-[11px] font-medium text-dimmed">Used in documents</p>
            <p v-if="detailRefsLoading" class="flex items-center gap-2 text-xs text-muted">
              <UIcon name="i-lucide-loader-circle" class="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
              Checking references…
            </p>
            <p v-else-if="!detailRefs.length" class="text-xs text-muted">
              Not referenced in any Markdown or JSON document.
            </p>
            <div v-else class="flex flex-wrap gap-1.5">
              <UButton
                v-for="refPath in detailRefs"
                :key="refPath"
                icon="i-lucide-file-text"
                :label="refPath"
                size="xs"
                color="neutral"
                variant="soft"
                @click="openReferencingDocument(refPath)"
              />
            </div>
          </div>
        </div>
      </template>
      <template #footer>
        <div v-if="detailFile" class="flex w-full items-center justify-between gap-2">
          <UButton
            icon="i-lucide-external-link"
            label="Open file"
            size="sm"
            color="neutral"
            variant="outline"
            :to="detailFile.url"
            target="_blank"
          />
          <UButton
            icon="i-lucide-trash-2"
            label="Delete"
            size="sm"
            color="error"
            variant="soft"
            @click="detailOpen = false; emit('delete', detailFile)"
          />
        </div>
      </template>
    </USlideover>
  </div>
</template>
