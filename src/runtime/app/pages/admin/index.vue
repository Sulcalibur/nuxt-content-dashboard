<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, onScopeDispose, ref, watch } from 'vue'
import type { CommandPaletteGroup, DropdownMenuItem } from '@nuxt/ui'
import {
  clearNuxtData,
  definePageMeta,
  navigateTo,
  useAsyncData,
  useHead,
  useRequestFetch,
  useRuntimeConfig,
  useSeoMeta,
} from '#imports'
import type { ContentDashboardSaveResult, ContentDocumentMeta, ContentMediaDestination, ContentMediaFile } from '../../composables/useContentDashboardApi'
import { contentDashboardErrorMessage, useContentDashboardApi } from '../../composables/useContentDashboardApi'
import type { PaletteComponent } from '../../utils/palette'
import {
  defaultEditorLayout,
  matchPageType,
  mergePageTypeOverride,
  slugifyTitle,
  starterDocument,
  type EditorLayout,
  type ResolvedPageType,
  type TemplateValues,
} from '../../utils/page-types'
import { parseDocument } from 'yaml'
import { findMdcProblems } from '../../utils/mdc'
import {
  assetMarkdown,
  fileName,
  isImagePath,
  suggestImageAlt,
} from '../../utils/assets'
import { DRAG_MIME, decodeDragPayload, hasDragPayload } from '../../utils/drag'

definePageMeta({ layout: false })

const runtimeConfig = useRuntimeConfig().public.contentDashboard
const { adminPath, content: hasContent } = runtimeConfig
/** Nuxt widens the generated runtime-config types; the palette is asserted here. */
const palette = runtimeConfig.palette as unknown as PaletteComponent[]
/** Page types, resolved at module setup. */
const pageTypes = runtimeConfig.types as unknown as ResolvedPageType[]
const api = useContentDashboardApi()

// The session is checked during SSR too (`useRequestFetch` forwards the
// request cookie), so an unauthenticated visitor is redirected before the page
// renders instead of after hydration.
const requestFetch = useRequestFetch()
const { data: session } = await useAsyncData('content-dashboard-session', () =>
  requestFetch<{ authenticated: boolean }>('/api/content-dashboard/session'),
)
if (session.value && !session.value.authenticated) {
  await navigateTo(`${adminPath}/login`)
}

// The document list and the editor are interactive admin data: they load in
// the browser, with the session cookie, once the session is confirmed.
const {
  data: documents,
  refresh: refreshDocuments,
  status: documentsStatus,
} = await useAsyncData('content-dashboard-documents', () => api.listDocuments(), {
  server: false,
  immediate: false,
})

watch(
  session,
  (value) => {
    if (value?.authenticated) void refreshDocuments()
  },
  { immediate: true },
)

const sidebarOpen = ref(false)
const selectedPath = ref<string | null>(null)
const selectedFolder = ref<string | null>(null)
const content = ref('')
const originalContent = ref('')
/** Hash of the on-disk content, sent back on save to detect conflicts. */
const documentVersion = ref('')
const loadingDocument = ref(false)
const saving = ref(false)
const saveResult = ref<ContentDashboardSaveResult | null>(null)
const error = ref('')
const wrap = ref(true)

/* --------------------------------- layout --------------------------------- */

type EditorTab = 'studio' | 'split' | 'preview' | 'diff' | 'history'
type Layout = 'studio' | 'split' | 'preview'

const LAYOUT_KEY = 'nuxt-content-dashboard:layout'
const SPLIT_KEY = 'nuxt-content-dashboard:split'
const TYPE_OVERRIDES_KEY = 'nuxt-content-dashboard:type-overrides'

/** The writing layout the editor returns to when a document is opened. */
const layout = ref<Layout>('studio')
const editorTab = ref<EditorTab>('studio')
/** Width of the editor column in split view, as a fraction of the pane. */
const splitRatio = ref(0.5)
const splitPane = ref<HTMLElement | null>(null)

function setTab(tab: EditorTab) {
  editorTab.value = tab
  if (tab !== 'diff' && tab !== 'history') {
    layout.value = tab
    window.localStorage.setItem(LAYOUT_KEY, tab)
  }
}

/** Drags the divider between the editor and the preview. */
function startResize(event: PointerEvent) {
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)

  const move = (moveEvent: PointerEvent) => {
    const rect = splitPane.value?.getBoundingClientRect()
    if (!rect?.width) return
    splitRatio.value = Math.min(
      0.8,
      Math.max(0.2, (moveEvent.clientX - rect.left) / rect.width),
    )
  }
  const stop = () => {
    handle.removeEventListener('pointermove', move)
    handle.removeEventListener('pointerup', stop)
    handle.removeEventListener('pointercancel', stop)
    window.localStorage.setItem(SPLIT_KEY, String(splitRatio.value))
  }
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', stop)
  handle.addEventListener('pointercancel', stop)
}

/** Keyboard equivalent of dragging the divider. */
function nudgeResize(event: KeyboardEvent) {
  const step = event.key === 'ArrowLeft' ? -0.05 : event.key === 'ArrowRight' ? 0.05 : 0
  if (!step) return
  event.preventDefault()
  splitRatio.value = Math.min(0.8, Math.max(0.2, splitRatio.value + step))
  window.localStorage.setItem(SPLIT_KEY, String(splitRatio.value))
}

/** The document as the preview sees it: the editor text, a beat behind typing. */
const previewContent = ref('')
let previewTimer: ReturnType<typeof setTimeout> | undefined
onScopeDispose(() => clearTimeout(previewTimer))

watch(content, (value) => {
  clearTimeout(previewTimer)
  previewTimer = setTimeout(() => {
    previewContent.value = value
  }, 200)
  detectSlashCommand()
})

const isMarkdown = computed(() =>
  selectedPath.value ? /\.(?:md|mdx)$/i.test(selectedPath.value) : false,
)

/* ------------------------------- palette --------------------------------- */

const paletteOpen = ref(false)
const paletteQuery = ref('')
/** Lets a dropped component or `//` quick-add control the palette. */
const paletteRef = ref<{
  chooseByName: (name: string) => void
  moveSelection: (delta: number) => void
  confirmSelection: () => boolean
} | null>(null)
/** The text an insert replaces; set by the slash command, null otherwise. */
const paletteRange = ref<{ start: number; end: number } | null>(null)
/** Where a block dropped from the palette goes, captured from the cursor. */
const dropRange = ref<{ start: number; end: number } | null>(null)

watch(paletteOpen, (value) => {
  if (!value) {
    paletteRange.value = null
    dropRange.value = null
  }
})

/**
 * Byte/character offset of the Markdown body inside `content.value` when
 * `#document-content` is rendered by Studio (which hides YAML frontmatter).
 */
function editorBodyOffset(): number {
  if (editorTab.value !== 'studio' || !isMarkdown.value) return 0
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(content.value)
  if (!match) return 0
  const rest = content.value.slice(match[0].length)
  return match[0].length + (rest.startsWith('\n') ? 1 : 0)
}

/** The editor's current selection in `content.value` coordinates. */
function editorSelection(): { start: number; end: number } {
  const textarea = document.getElementById('document-content') as HTMLTextAreaElement | null
  const offset = editorBodyOffset()
  const length = content.value.length
  const localStart = textarea ? textarea.selectionStart : length - offset
  const localEnd = textarea ? textarea.selectionEnd : length - offset
  const start = Math.max(offset, Math.min(offset + localStart, length))
  const end = Math.max(start, Math.min(offset + localEnd, length))
  return { start, end }
}

/**
 * Typing `//[query]` anywhere (or `/[query]` at the start of a line) opens the
 * quick-add palette; arrow keys navigate and Enter inserts, replacing the
 * `//query` trigger text cleanly.
 */
function detectSlashCommand() {
  if (!import.meta.client) return
  const textarea = document.getElementById('document-content') as HTMLTextAreaElement | null
  if (!textarea || document.activeElement !== textarea) return

  const offset = editorBodyOffset()
  const caret = textarea.selectionStart
  const beforeCaret = textarea.value.slice(0, caret)
  const doubleSlash = /(?:^|\s)\/\/([\w-]*)$/.exec(beforeCaret)
  const singleSlash = !doubleSlash ? /(?:^|\n)\/([\w-]*)$/.exec(beforeCaret) : null
  const match = doubleSlash ?? singleSlash
  if (match) {
    const typed = match[1] ?? ''
    const triggerLen = doubleSlash ? 2 : 1
    paletteQuery.value = typed
    paletteRange.value = { start: offset + caret - typed.length - triggerLen, end: offset + caret }
    paletteOpen.value = true
  } else if (paletteOpen.value && paletteRange.value) {
    paletteOpen.value = false
  }
}

/** Keyboard navigation for `//` quick-add while typing in the editor. */
function onEditorKeydown(event: KeyboardEvent) {
  if (!paletteOpen.value || !paletteRange.value) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    paletteRef.value?.moveSelection(1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    paletteRef.value?.moveSelection(-1)
  } else if (event.key === 'Enter' && !event.shiftKey) {
    if (paletteRef.value?.confirmSelection()) {
      event.preventDefault()
    }
  } else if (event.key === 'Escape') {
    event.preventDefault()
    paletteOpen.value = false
  }
}

/** Inserts palette text at the drop point, the slash command or the caret. */
function insertSnippet({ text, caret }: { text: string; caret: number }) {
  const textarea = document.getElementById('document-content') as HTMLTextAreaElement | null
  const offset = editorBodyOffset()
  const range = dropRange.value ?? paletteRange.value ?? editorSelection()
  const before = content.value.slice(0, range.start)
  const after = content.value.slice(range.end)
  // Blocks start on their own line.
  const lead = before && !before.endsWith('\n') ? '\n\n' : ''
  const trail = after && !after.startsWith('\n') ? '\n' : ''

  content.value = `${before}${lead}${text}${trail}${after}`
  paletteRange.value = null
  dropRange.value = null
  if (editorTab.value === 'preview') {
    editorTab.value = layout.value === 'preview' ? 'split' : layout.value
  }

  const position = Math.max(0, before.length + lead.length + caret - offset)
  nextTick(() => {
    if (!textarea) return
    textarea.focus()
    textarea.setSelectionRange(position, position)
  })
}

/* --------------------------------- checks -------------------------------- */

const mdcProblems = computed(() =>
  isMarkdown.value
    ? findMdcProblems(
        previewContent.value,
        palette.map((entry) => entry.name),
      )
    : [],
)

/** Links and images of the unsaved text that do not resolve on disk. */
const linkProblems = ref<Array<{ line: number; kind: string; message: string }>>([])
let checkTimer: ReturnType<typeof setTimeout> | undefined
onScopeDispose(() => clearTimeout(checkTimer))

watch([previewContent, selectedPath], () => {
  clearTimeout(checkTimer)
  checkTimer = setTimeout(async () => {
    const path = selectedPath.value
    if (!path || !isMarkdown.value) {
      linkProblems.value = []
      return
    }
    try {
      linkProblems.value = (await api.checkReferences(path, previewContent.value)).problems
    } catch {
      // The check is a hint; a failure must not get in the way of editing.
      linkProblems.value = []
    }
  }, 600)
})

const problems = computed(() =>
  [...mdcProblems.value, ...linkProblems.value].sort((a, b) => a.line - b.line),
)

/* ----------------------------- commit options ---------------------------- */

const AUTHOR_KEY = 'nuxt-content-dashboard:author'
const PUSH_KEY = 'nuxt-content-dashboard:push'

const commitOpen = ref(false)
const commitMessage = ref('')
const commitPush = ref(runtimeConfig.gitPush)
const authorName = ref('')
const authorEmail = ref('')

/** Both author fields are needed, or neither. */
const authorIncomplete = computed(
  () => Boolean(authorName.value.trim()) !== Boolean(authorEmail.value.trim()),
)

/** What the next save sends; an empty message or author uses the defaults. */
function commitOptions() {
  const name = authorName.value.trim()
  const email = authorEmail.value.trim()
  return {
    message: commitMessage.value.trim() || undefined,
    push: commitPush.value,
    author: name && email ? { name, email } : undefined,
  }
}

watch([commitPush, authorName, authorEmail], () => {
  try {
    window.localStorage.setItem(PUSH_KEY, String(commitPush.value))
    window.localStorage.setItem(
      AUTHOR_KEY,
      JSON.stringify({ name: authorName.value, email: authorEmail.value }),
    )
  } catch {
    // Storage is unavailable; the options last for this visit only.
  }
})

const fmVersion = ref(0)
const restoredCommit = ref('')
/** Collection and schema fields, when Nuxt Content can tell us. */
const schema = ref<{ collection: string | null; fields: Record<string, string> } | null>(null)
/** Browser-saved per-page-type layout overrides from the Layout Studio. */
const typeOverrides = ref<Record<string, ResolvedPageType>>({})
const layoutEditorOpen = ref(false)

/** Configured page type of the open document, from its path. */
const configuredType = computed(() => matchPageType(selectedPath.value ?? '', pageTypes))

/** Fallback synthetic page type for files that do not match a configured type. */
const fallbackType = computed<ResolvedPageType>(() => ({
  id: 'document',
  label: selectedPath.value && /\.json$/i.test(selectedPath.value) ? 'Data file' : 'Document',
  icon: selectedPath.value && /\.json$/i.test(selectedPath.value) ? 'i-lucide-braces' : 'i-lucide-file-text',
  match: selectedPath.value ? [selectedPath.value] : [],
  draftField: selectedPath.value && /\.json$/i.test(selectedPath.value) ? undefined : 'draft',
  fields: {},
  layout: [],
}))

const activeType = computed<ResolvedPageType | null>(() => {
  const base = configuredType.value
  if (!base) return typeOverrides.value.document ?? null
  const override = typeOverrides.value[base.id]
  return override ? mergePageTypeOverride(base, override) : base
})

const editableType = computed<ResolvedPageType>(() => activeType.value ?? fallbackType.value)

/** Components available for the active page type (filtered when configured). */
const scopedPalette = computed<PaletteComponent[]>(() => {
  const allowed = editableType.value.components
  if (!allowed) return palette
  const set = new Set(allowed)
  return palette.filter((entry) => set.has(entry.name))
})

const isComponentsScoped = computed(() => Boolean(editableType.value.components))

const isTypeCustomized = computed(() => Boolean(typeOverrides.value[editableType.value.id]))

const activeEditorLayout = computed<EditorLayout>(() =>
  defaultEditorLayout(selectedPath.value ?? '', activeType.value),
)

const layoutLabels: Record<EditorLayout, string> = {
  editorial: 'Editorial',
  media: 'Media',
  form: 'Form',
  split: 'Split',
}

/** Keys present in the open file's frontmatter/JSON that aren't in the blueprint yet. */
const discoveredKeys = computed<string[]>(() => {
  if (!selectedPath.value) return []
  const known = new Set(Object.keys(editableType.value.fields))
  try {
    if (/\.json$/i.test(selectedPath.value)) {
      const parsed = JSON.parse(content.value || '{}') as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return Object.keys(parsed as Record<string, unknown>).filter((key) => !known.has(key))
      }
      return []
    }
    const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content.value)
    if (!match) return []
    const parsed = parseDocument(match[1] ?? '').toJS() as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return Object.keys(parsed as Record<string, unknown>).filter((key) => !known.has(key))
    }
  } catch {
    return []
  }
  return []
})

/** All frontmatter & blueprint field keys for Markdown `$doc.<key>` bindings. */
const frontmatterKeys = computed<string[]>(() => {
  if (!isMarkdown.value) return []
  const keys = new Set<string>(Object.keys(editableType.value.fields))
  for (const key of discoveredKeys.value) keys.add(key)
  return [...keys]
})

function persistTypeOverrides() {
  try {
    window.localStorage.setItem(TYPE_OVERRIDES_KEY, JSON.stringify(typeOverrides.value))
  } catch {
    // Storage unavailable; overrides apply for this session only.
  }
}

function updateEditableType(next: ResolvedPageType) {
  typeOverrides.value = { ...typeOverrides.value, [next.id]: next }
  persistTypeOverrides()
}

function updateActiveEditorLayout(nextLayout: EditorLayout) {
  updateEditableType({ ...editableType.value, editorLayout: nextLayout })
  editorTab.value = nextLayout === 'split' ? 'split' : 'studio'
}

function resetEditableType() {
  const { [editableType.value.id]: _removed, ...rest } = typeOverrides.value
  typeOverrides.value = rest
  persistTypeOverrides()
  const next = defaultEditorLayout(selectedPath.value ?? '', configuredType.value)
  editorTab.value = next === 'split' ? 'split' : 'studio'
}

const ROOT_LOCATION = '__root__'
const NEW_FOLDER_LOCATION = '__new__'

const createOpen = ref(false)
const createTitle = ref('')
const createPath = ref('')
const createPathTouched = ref(false)
const createTemplate = ref('page')
const createLocation = ref(ROOT_LOCATION)
const createNewFolder = ref('')
const createLocationTouched = ref(false)
const creating = ref(false)
const renameOpen = ref(false)
const renameTo = ref('')
const renaming = ref(false)
const deleteOpen = ref(false)
const deleting = ref(false)

const isDirty = computed(() => selectedPath.value !== null && content.value !== originalContent.value)
const documentCount = computed(() => documents.value?.documents.length ?? 0)
const documentMetas = computed<ContentDocumentMeta[]>(() =>
  documents.value?.meta ?? (documents.value?.documents ?? []).map((path) => ({ path })),
)

const folderItems = computed(() => {
  const folder = selectedFolder.value
  if (folder === null) return []
  return documentMetas.value.filter((entry) => {
    const type = matchPageType(entry.path, pageTypes)
    if (type?.sidebar === 'overview') return false
    const sep = entry.path.lastIndexOf('/')
    const itemFolder = sep === -1 ? '' : entry.path.slice(0, sep)
    return itemFolder === folder
  })
})

const folderNames = computed(() => {
  const set = new Set<string>()
  for (const entry of documentMetas.value) {
    const type = matchPageType(entry.path, pageTypes)
    if (type?.sidebar === 'overview') continue
    const sep = entry.path.lastIndexOf('/')
    set.add(sep === -1 ? '' : entry.path.slice(0, sep))
  }
  return [...set].sort((a, b) => a.localeCompare(b))
})

const searchGroups = computed<CommandPaletteGroup[]>(() => {
  const actions: CommandPaletteGroup['items'] = [
    {
      label: 'New document',
      icon: 'i-lucide-plus',
      onSelect: () => openCreate(),
    },
    {
      label: 'Open media library',
      icon: 'i-lucide-image',
      onSelect: () => void openMedia(),
    },
  ]
  if (selectedPath.value) {
    actions.push(
      {
        label: 'Customize page layout',
        icon: 'i-lucide-layout-template',
        onSelect: () => {
          layoutEditorOpen.value = true
        },
      },
      {
        label: 'Duplicate current document',
        icon: 'i-lucide-copy-plus',
        onSelect: () => void duplicateDocument(selectedPath.value!),
      },
    )
  }

  return [
    {
      id: 'actions',
      label: 'Quick actions',
      items: actions,
    },
    {
      id: 'documents',
      label: 'Documents',
      items: documentMetas.value.map((entry) => ({
        label: entry.title || entry.path.slice(entry.path.lastIndexOf('/') + 1),
        suffix: entry.path,
        icon: matchPageType(entry.path, pageTypes)?.icon ?? 'i-lucide-file-text',
        onSelect: () => void selectDocument(entry.path),
      })),
    },
    {
      id: 'folders',
      label: 'Folders',
      items: folderNames.value.map((folder) => ({
        label: folder || 'Root folder',
        icon: 'i-lucide-folder-open',
        onSelect: () => selectFolder(folder),
      })),
    },
  ]
})

function selectFolder(folder: string) {
  if (isDirty.value && !window.confirm('Discard your unsaved changes?')) return
  sidebarOpen.value = false
  mediaPageOpen.value = false
  selectedPath.value = null
  selectedFolder.value = folder
  content.value = ''
  originalContent.value = ''
  saveResult.value = null
  error.value = ''
}

function openCreateInFolder(folder: string) {
  openCreate()
  createLocationTouched.value = true
  createLocation.value = folder || ROOT_LOCATION
  const matching = creatableTypes.value.find((type) => {
    const sample = folder ? `${folder}/sample.md` : 'sample.md'
    const jsonSample = folder ? `${folder}/sample.json` : 'sample.json'
    return matchPageType(sample, [type]) || matchPageType(jsonSample, [type])
  })
  if (matching) {
    createTemplate.value = matching.id
  } else if (folder) {
    createTemplate.value = 'root-page'
    createPath.value = `${folder}/untitled.md`
    createPathTouched.value = true
  }
}

async function duplicateDocument(path: string) {
  error.value = ''
  try {
    const source =
      selectedPath.value === path
        ? content.value
        : (await api.getDocument(path)).content
    const dot = path.lastIndexOf('.')
    const stem = dot > 0 ? path.slice(0, dot) : path
    const ext = dot > 0 ? path.slice(dot) : ''
    const existing = new Set(documents.value?.documents ?? [])
    let candidate = `${stem}-copy${ext}`
    let counter = 2
    while (existing.has(candidate)) {
      candidate = `${stem}-copy-${counter++}${ext}`
    }
    // Keep duplicated Markdown posts as drafts so they don't publish accidentally.
    const nextContent = /\.(?:md|mdx)$/i.test(candidate)
      ? source.replace(/^(---\r?\n[\s\S]*?^draft:\s*)false(\s*$)/m, '$1true$2')
      : source
    const result = await api.createDocument(candidate, nextContent, commitOptions())
    await refreshDocuments()
    await selectDocument(candidate)
    saveResult.value = result
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  }
}

async function deleteDocumentByPath(path: string) {
  if (selectedPath.value === path) {
    deleteOpen.value = true
    return
  }
  await selectDocument(path)
  deleteOpen.value = true
}

/** Overflow menu for narrow viewports so the navbar never crowds or clips. */
const documentMenuItems = computed<DropdownMenuItem[][]>(() => {
  const groups: DropdownMenuItem[][] = []
  if (selectedPath.value) {
    const primary: DropdownMenuItem[] = []
    if (isDraft.value !== null) {
      primary.push({
        label: isDraft.value ? 'Publish (currently Draft)' : 'Mark as draft',
        icon: isDraft.value ? 'i-lucide-eye' : 'i-lucide-eye-off',
        onSelect: () => toggleDraft(),
      })
    }
    primary.push(
      {
        label: copied.value ? 'Path copied' : 'Copy path',
        icon: copied.value ? 'i-lucide-check' : 'i-lucide-copy',
        onSelect: () => void copyPath(),
      },
      {
        label: 'Media library',
        icon: 'i-lucide-image',
        onSelect: () => void openMedia(),
      },
      {
        label: 'Rename or move',
        icon: 'i-lucide-pencil',
        onSelect: () => openRename(),
      },
      {
        label: 'Duplicate document',
        icon: 'i-lucide-copy-plus',
        onSelect: () => void duplicateDocument(selectedPath.value!),
      },
    )
    groups.push(primary)
    groups.push([
      {
        label: 'Delete document',
        icon: 'i-lucide-trash-2',
        color: 'error',
        onSelect: () => {
          deleteOpen.value = true
        },
      },
    ])
  }
  groups.push([
    {
      label: 'View public site',
      icon: 'i-lucide-arrow-up-right',
      to: '/',
      target: '_blank',
    },
  ])
  return groups
})

useSeoMeta({ title: 'Content dashboard' })
useHead({
  htmlAttrs: { class: 'nuxt-content-dashboard-page' },
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
})

async function selectDocument(path: string, line?: number) {
  if (mediaPageOpen.value && path === selectedPath.value) {
    sidebarOpen.value = false
    mediaPageOpen.value = false
    selectedFolder.value = null
    return
  }
  if (isDirty.value && !window.confirm('Discard your unsaved changes?')) return
  // On mobile the sidebar is a slideover: close it once a file is picked.
  sidebarOpen.value = false
  mediaPageOpen.value = false
  selectedFolder.value = null
  saveResult.value = null
  error.value = ''
  restoredCommit.value = ''
  paletteOpen.value = false
  paletteRange.value = null
  loadingDocument.value = true
  try {
    const document = await api.getDocument(path)
    selectedPath.value = document.path
    content.value = document.content
    originalContent.value = document.content
    previewContent.value = document.content
    documentVersion.value = document.version ?? ''
    fmVersion.value++
    editorTab.value = activeEditorLayout.value === 'split' ? 'split' : 'studio'
    // A draft written against this exact file version can be offered back.
    const draft = readDraft(document.path)
    recovered.value =
      draft && draft.base === (document.version ?? '') && draft.content !== document.content
        ? draft
        : null
    if (!recovered.value) clearDraft(document.path)
    // The schema route only exists in apps with @nuxt/content.
    if (hasContent) {
      try {
        schema.value = await api.getSchema(document.path)
      } catch {
        schema.value = null
      }
    } else {
      schema.value = null
    }
    if (line) {
      await nextTick()
      focusLine(line)
    }
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  } finally {
    loadingDocument.value = false
  }
}

/** Selects a line in the editor and scrolls it into view. */
function focusLine(line: number) {
  const textarea = document.getElementById('document-content') as HTMLTextAreaElement | null
  if (!textarea) return
  const lines = textarea.value.split('\n')
  const index = lines.slice(0, Math.max(line - 1, 0)).reduce((total, text) => total + text.length + 1, 0)
  textarea.focus()
  textarea.setSelectionRange(index, index + (lines[line - 1]?.length ?? 0))
  // The editor uses leading-7 (1.75rem = 28px).
  textarea.scrollTop = Math.max(0, (line - 3) * 28)
}

async function saveDocument(options: { force?: boolean } = {}) {
  if (!selectedPath.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    const result = await api.saveDocument(
      selectedPath.value,
      content.value,
      // Without a version the save overwrites whatever is on disk.
      options.force ? undefined : documentVersion.value || undefined,
      commitOptions(),
    )
    saveResult.value = result
    documentVersion.value = result.version ?? documentVersion.value
    originalContent.value = content.value
    restoredCommit.value = ''
    recovered.value = null
    clearDraft(selectedPath.value)
    // The message described this save only.
    commitMessage.value = ''
  } catch (cause) {
    saveResult.value = null
    if (isConflict(cause)) await openConflict()
    else error.value = contentDashboardErrorMessage(cause)
  } finally {
    saving.value = false
  }
}

/* ------------------------------ draft recovery --------------------------- */

const DRAFT_PREFIX = 'nuxt-content-dashboard:draft:'

interface StoredDraft {
  /** Content hash of the file the draft was written against. */
  base: string
  content: string
  savedAt: number
}

/** A draft found for the open document, offered above the editor. */
const recovered = ref<StoredDraft | null>(null)

function readDraft(path: string): StoredDraft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_PREFIX + path)
    const draft = raw ? (JSON.parse(raw) as StoredDraft) : null
    return draft && typeof draft.content === 'string' ? draft : null
  } catch {
    return null
  }
}

function clearDraft(path: string | null) {
  if (!path) return
  try {
    window.localStorage.removeItem(DRAFT_PREFIX + path)
  } catch {
    // Storage is unavailable; there is nothing to clear.
  }
}

// Keep unsaved text in this browser, so a reload or a crash does not lose it.
let draftTimer: ReturnType<typeof setTimeout> | undefined
onScopeDispose(() => clearTimeout(draftTimer))

watch([content, originalContent], () => {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(() => {
    const path = selectedPath.value
    if (!path || !import.meta.client) return
    try {
      if (content.value !== originalContent.value) {
        const draft: StoredDraft = {
          base: documentVersion.value,
          content: content.value,
          savedAt: Date.now(),
        }
        window.localStorage.setItem(DRAFT_PREFIX + path, JSON.stringify(draft))
      } else if (!recovered.value) {
        clearDraft(path)
      }
    } catch {
      // Storage is full or unavailable; the text stays in the editor.
    }
  }, 500)
})

function restoreDraft() {
  if (!recovered.value) return
  content.value = recovered.value.content
  previewContent.value = content.value
  fmVersion.value++
  recovered.value = null
}

function discardDraft() {
  clearDraft(selectedPath.value)
  recovered.value = null
}

/* -------------------------------- conflict ------------------------------- */

const conflictOpen = ref(false)
/** The file as it is on disk now, when it changed under the editor. */
const conflict = ref<{ content: string; version: string } | null>(null)

function isConflict(cause: unknown): boolean {
  const status = cause as { statusCode?: number; status?: number }
  return status.statusCode === 409 || status.status === 409
}

async function openConflict() {
  if (!selectedPath.value) return
  try {
    const disk = await api.getDocument(selectedPath.value)
    conflict.value = { content: disk.content, version: disk.version ?? '' }
    conflictOpen.value = true
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  }
}

/** The file from disk replaces the editor text. */
function takeDiskVersion() {
  if (!conflict.value) return
  content.value = conflict.value.content
  originalContent.value = conflict.value.content
  previewContent.value = conflict.value.content
  documentVersion.value = conflict.value.version
  fmVersion.value++
  conflictOpen.value = false
  conflict.value = null
  error.value = ''
}

/**
 * The diff shows the editor text against the new disk version. Saving after
 * that overwrites the disk version, which the person has now seen.
 */
function compareWithDisk() {
  if (!conflict.value) return
  originalContent.value = conflict.value.content
  documentVersion.value = conflict.value.version
  conflictOpen.value = false
  conflict.value = null
  error.value = ''
  setTab('diff')
}

async function overwriteWithMine() {
  conflictOpen.value = false
  conflict.value = null
  await saveDocument({ force: true })
}

/* ----------------------------- create page ----------------------------- */

/** Fallback templates when no page type declares a create template. */
const legacyTemplates = [
  { label: 'Root page (/slug)', value: 'root-page' },
  { label: 'Page', value: 'page' },
  { label: 'Blog post', value: 'blog' },
  { label: 'Data file (JSON)', value: 'data' },
  { label: 'Blank file', value: 'blank' },
]

const creatableTypes = computed(() => pageTypes.filter((type) => type.create))

const templateOptions = computed(() =>
  creatableTypes.value.length
    ? [
        ...creatableTypes.value.map((type) => ({
          label: type.label,
          value: type.id,
        })),
        { label: 'Root page (/slug)', value: 'root-page' },
        { label: 'Blank file', value: 'blank' },
      ]
    : legacyTemplates,
)

const createType = computed(
  () => pageTypes.find((type) => type.id === createTemplate.value) ?? null,
)

const createValues = computed<TemplateValues>(() => ({
  title: createTitle.value.trim() || 'Untitled',
  slug: slugifyTitle(createTitle.value) || 'untitled',
  today: new Date().toISOString().slice(0, 10),
  type: createTemplate.value,
}))

function slugifyNestedFolder(raw: string): string {
  return raw
    .split(/[\\/]+/)
    .map((segment) => slugifyTitle(segment))
    .filter(Boolean)
    .join('/')
}

const createNewFolderSlug = computed(() => slugifyNestedFolder(createNewFolder.value))

const locationOptions = computed(() => [
  { label: 'Root (/slug)', value: ROOT_LOCATION },
  ...folderNames.value.filter(Boolean).map((folder) => ({ label: `${folder}/`, value: folder })),
  { label: '+ New folder…', value: NEW_FOLDER_LOCATION },
])

function defaultLocationForTemplate(templateId: string): string {
  const type = pageTypes.find((item) => item.id === templateId)
  if (type?.create?.path) {
    const slash = type.create.path.lastIndexOf('/')
    return slash === -1 ? ROOT_LOCATION : type.create.path.slice(0, slash)
  }
  if (templateId === 'blog') return 'blog'
  if (templateId === 'data') return 'data'
  if (templateId === 'page') return 'pages'
  return ROOT_LOCATION
}

watch(createTemplate, (value) => {
  if (!createLocationTouched.value) {
    createLocation.value = defaultLocationForTemplate(value)
  }
})

const suggestedPath = computed(() => {
  const starter = createType.value
    ? starterDocument(createType.value, createValues.value)
    : null
  const slug = createValues.value.slug
  const defaultPath = starter
    ? starter.path
    : createTemplate.value === 'blog'
      ? `blog/${slug}.md`
      : createTemplate.value === 'data'
        ? `data/${slug}.json`
        : createTemplate.value === 'root-page' || createTemplate.value === 'blank'
          ? `${slug}.md`
          : `pages/${slug}.md`

  const filename = defaultPath.slice(defaultPath.lastIndexOf('/') + 1)
  const dir =
    createLocation.value === NEW_FOLDER_LOCATION
      ? createNewFolderSlug.value
      : createLocation.value === ROOT_LOCATION
        ? ''
        : createLocation.value
  return dir ? `${dir}/${filename}` : filename
})

const createUrlPreview = computed(() => {
  const clean = createPath.value.trim().replace(/^\/+/, '')
  if (!clean || !/\.(?:md|mdx)$/i.test(clean)) return ''
  const withoutExt = clean.replace(/\.(?:md|mdx)$/i, '')
  if (withoutExt === 'index') return '/'
  if (withoutExt.endsWith('/index')) {
    return `/${withoutExt.slice(0, -'/index'.length)}`
  }
  return `/${withoutExt}`
})

watch(suggestedPath, (value) => {
  if (!createPathTouched.value) createPath.value = value
})

function openCreate() {
  createTitle.value = ''
  createNewFolder.value = ''
  createPathTouched.value = false
  createLocationTouched.value = false
  const initialTemplate = templateOptions.value[0]?.value ?? 'root-page'
  createTemplate.value = initialTemplate
  createLocation.value = defaultLocationForTemplate(initialTemplate)
  createPath.value = suggestedPath.value
  createOpen.value = true
}

function templateContent(): string {
  const starter = createType.value
    ? starterDocument(createType.value, createValues.value)
    : null
  if (starter) return starter.content

  const title = createValues.value.title
  const date = createValues.value.today
  switch (createTemplate.value) {
    case 'blog':
      return `---\ntitle: ${JSON.stringify(title)}\ndescription: ''\ndate: ${date}\ncategories: []\ndraft: true\n---\n\n# ${title}\n\n`
    case 'root-page':
    case 'page':
      return `---\ntitle: ${JSON.stringify(title)}\ndescription: ''\ndraft: false\n---\n\n# ${title}\n\n`
    case 'data':
      return `{\n  "name": ${JSON.stringify(title)}\n}\n`
    default:
      return ''
  }
}

async function createDocument() {
  const path = createPath.value.trim()
  if (!path || creating.value) return
  creating.value = true
  error.value = ''
  try {
    const result = await api.createDocument(path, templateContent(), commitOptions())
    createOpen.value = false
    await refreshDocuments()
    await selectDocument(path)
    saveResult.value = result
    commitMessage.value = ''
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  } finally {
    creating.value = false
  }
}

/* ------------------------------ rename/delete ------------------------------ */

function openRename() {
  if (!selectedPath.value) return
  renameTo.value = selectedPath.value
  renameOpen.value = true
}

async function renameDocument() {
  const from = selectedPath.value
  const to = renameTo.value.trim()
  if (!from || !to || renaming.value) return
  renaming.value = true
  error.value = ''
  try {
    const result = await api.renameDocument(from, to)
    renameOpen.value = false
    await refreshDocuments()
    await selectDocument(to)
    saveResult.value = result
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  } finally {
    renaming.value = false
  }
}

async function deleteDocument() {
  if (!selectedPath.value || deleting.value) return
  deleting.value = true
  error.value = ''
  try {
    saveResult.value = await api.deleteDocument(selectedPath.value)
    deleteOpen.value = false
    clearDraft(selectedPath.value)
    selectedPath.value = null
    content.value = ''
    originalContent.value = ''
    await refreshDocuments()
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  } finally {
    deleting.value = false
  }
}

/* -------------------------------- copy path ------------------------------- */

const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
onScopeDispose(() => clearTimeout(copiedTimer))

async function copyPath() {
  if (!selectedPath.value) return
  try {
    await navigator.clipboard.writeText(selectedPath.value)
    copied.value = true
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => (copied.value = false), 2000)
  } catch {
    copied.value = false
  }
}

/* --------------------------------- preview -------------------------------- */

/* ------------------------------- history ---------------------------------- */

function restoreRevision(revision: string, commit: string) {
  content.value = revision
  previewContent.value = revision
  restoredCommit.value = commit
  fmVersion.value++
  setTab(activeEditorLayout.value === 'split' ? 'split' : 'studio')
  saveResult.value = null
  error.value = ''
}

/* ------------------------------- publishing ------------------------------- */

/**
 * The frontmatter key the publishing toggle reads; `null` hides it. A document
 * with no page type uses the default key.
 */
const draftKey = computed(() =>
  activeType.value ? (activeType.value.draftField ?? null) : 'draft',
)

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** `true` draft, `false` published, `null` when this type has no toggle. */
const isDraft = computed<boolean | null>(() => {
  const key = draftKey.value
  if (!key || !selectedPath.value || !/\.(?:md|mdx)$/i.test(selectedPath.value)) return null
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content.value)
  if (!match) return null
  const found = new RegExp(`^${escapeRegExp(key)}:\\s*(?:true|false)\\s*$`, 'm').exec(match[1] ?? '')
  return found ? /true/.test(found[0]) : false
})

function toggleDraft() {
  const key = draftKey.value
  if (!key || isDraft.value === null) return
  const next = !isDraft.value
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content.value)
  if (!match) return
  const yaml = match[1] ?? ''
  const pattern = new RegExp(`^${escapeRegExp(key)}:.*$`, 'm')
  const updated = pattern.test(yaml)
    ? yaml.replace(pattern, `${key}: ${next}`)
    : `${yaml.trimEnd()}\n${key}: ${next}`
  content.value = `---\n${updated}\n---${content.value.slice(match[0].length)}`
}

/* ---------------------------- unsaved changes ----------------------------- */

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!isDirty.value) return
  event.preventDefault()
  event.returnValue = ''
}

onMounted(() => {
  window.addEventListener('beforeunload', onBeforeUnload)

  // Restore the writing layout and any saved page-type layout overrides.
  const storedLayout = window.localStorage.getItem(LAYOUT_KEY)
  const storedSplit = Number(window.localStorage.getItem(SPLIT_KEY))
  if (storedLayout === 'studio' || storedLayout === 'split' || storedLayout === 'preview') {
    layout.value = storedLayout
  } else {
    layout.value = 'studio'
  }
  if (storedSplit >= 0.2 && storedSplit <= 0.8) splitRatio.value = storedSplit
  editorTab.value = layout.value

  try {
    const storedOverrides = JSON.parse(
      window.localStorage.getItem(TYPE_OVERRIDES_KEY) ?? 'null',
    ) as Record<string, ResolvedPageType> | null
    if (storedOverrides && typeof storedOverrides === 'object') {
      typeOverrides.value = storedOverrides
    }
  } catch {
    // Ignore malformed stored overrides.
  }

  // Restore the active media destination (defaults to server storage).
  const storedMediaDest = window.localStorage.getItem(MEDIA_DEST_KEY)
  if (storedMediaDest) mediaDestination.value = storedMediaDest

  // Commit options: the push choice and the author are remembered.
  const storedPush = window.localStorage.getItem(PUSH_KEY)
  if (storedPush === 'true' || storedPush === 'false') commitPush.value = storedPush === 'true'
  try {
    const author = JSON.parse(window.localStorage.getItem(AUTHOR_KEY) ?? 'null') as {
      name?: string
      email?: string
    } | null
    authorName.value = author?.name ?? ''
    authorEmail.value = author?.email ?? ''
  } catch {
    // A stored value that is not JSON is ignored.
  }
})
onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload))

/* -------------------------------- media ----------------------------------- */

const MEDIA_DEST_KEY = 'nuxt-content-dashboard:media-destination'

const mediaPageOpen = ref(false)
const mediaOpen = ref(false)
const mediaFiles = ref<ContentMediaFile[]>([])
const mediaDirectories = ref<string[]>([])
const mediaDestinations = ref<ContentMediaDestination[]>([])
const mediaDestination = ref('')
const mediaCurrentDir = ref('')
const mediaMaxSize = ref(0)
const mediaTruncated = ref(false)
const mediaPending = ref(false)
const creatingMediaFolder = ref(false)
const mediaError = ref('')
const copiedMediaUrl = ref('')
let copiedMediaTimer: ReturnType<typeof setTimeout> | undefined
onScopeDispose(() => clearTimeout(copiedMediaTimer))
/** Set while the palette waits for a file: the media library fills a prop instead of the document. */
const mediaPick = ref<((url: string, name: string) => void) | null>(null)
const mediaPicking = computed(() => mediaOpen.value && mediaPick.value !== null)
const canInsertMedia = computed(() => Boolean(mediaPick.value) || Boolean(selectedPath.value && isMarkdown.value))

/** Selected image awaiting optional accessibility details (alt text, decorative, title). */
const pendingImageInsert = ref<ContentMediaFile | null>(null)
const pendingImageAlt = ref('')
const pendingImageDecorative = ref(false)
const pendingImageTitle = ref('')

// Closing the library without choosing leaves nothing waiting for a file.
watch(mediaOpen, (value) => {
  if (!value) {
    mediaPick.value = null
    pendingImageInsert.value = null
  }
})

const storageSettingsDoc = computed(() =>
  (documents.value?.documents ?? []).find((doc) => matchPageType(doc, pageTypes)?.sidebar === 'overview') ?? null,
)

const activeMediaDestinationInfo = computed(() =>
  mediaDestinations.value.find((entry) => entry.id === mediaDestination.value) ??
  mediaDestinations.value.find((entry) => entry.default) ??
  null,
)

function onMediaSettingsSaved(nextDefault: string) {
  mediaDestination.value = nextDefault
  mediaCurrentDir.value = ''
  try {
    window.localStorage.setItem(MEDIA_DEST_KEY, nextDefault)
  } catch {
    // Ignore storage errors.
  }
}

function selectMediaDestination(id: string) {
  if (mediaDestination.value === id) return
  mediaDestination.value = id
  mediaCurrentDir.value = ''
  try {
    window.localStorage.setItem(MEDIA_DEST_KEY, id)
  } catch {
    // Ignore storage errors.
  }
  void refreshMedia()
}

async function refreshMedia() {
  mediaPending.value = true
  mediaError.value = ''
  try {
    const listing = await api.listMedia(mediaDestination.value || undefined)
    mediaDestinations.value = listing.destinations
    mediaDestination.value = listing.destination
    mediaFiles.value = listing.media
    mediaDirectories.value = listing.directories ?? []
    mediaMaxSize.value = listing.maxSize
    mediaTruncated.value = listing.truncated
  } catch (cause) {
    // Never show another destination's files under a destination that failed
    // to list (for example an S3/R2 bucket whose credentials are not set yet).
    mediaFiles.value = []
    mediaDirectories.value = []
    mediaTruncated.value = false
    mediaError.value = contentDashboardErrorMessage(cause)
  } finally {
    mediaPending.value = false
  }
}

async function openMedia() {
  mediaOpen.value = true
  await refreshMedia()
}

async function openMediaPage() {
  sidebarOpen.value = false
  selectedFolder.value = null
  mediaPageOpen.value = true
  await refreshMedia()
}

function openStorageSettingsFromMedia() {
  if (!storageSettingsDoc.value) return
  void selectDocument(storageSettingsDoc.value)
}

async function createMediaFolder(directory: string) {
  if (!directory.trim() || creatingMediaFolder.value) return
  creatingMediaFolder.value = true
  mediaError.value = ''
  try {
    const result = await api.createMediaDirectory(mediaDestination.value, directory)
    await refreshMedia()
    mediaCurrentDir.value = result.directory
  } catch (cause) {
    mediaError.value = contentDashboardErrorMessage(cause)
  } finally {
    creatingMediaFolder.value = false
  }
}

async function renameMediaFolder(payload: { from: string; to: string }) {
  if (!payload.from || !payload.to || payload.from === payload.to) return
  mediaPending.value = true
  mediaError.value = ''
  try {
    const result = await api.renameMediaDirectory(mediaDestination.value, payload.from, payload.to)
    if (mediaCurrentDir.value === result.from) {
      mediaCurrentDir.value = result.to
    } else if (mediaCurrentDir.value.startsWith(`${result.from}/`)) {
      mediaCurrentDir.value = `${result.to}${mediaCurrentDir.value.slice(result.from.length)}`
    }
    await refreshMedia()
  } catch (cause) {
    mediaError.value = contentDashboardErrorMessage(cause)
  } finally {
    mediaPending.value = false
  }
}

async function deleteMediaFolder(directory: string) {
  if (!directory) return
  mediaPending.value = true
  mediaError.value = ''
  try {
    const result = await api.deleteMediaDirectory(mediaDestination.value, directory)
    if (
      mediaCurrentDir.value === result.directory ||
      mediaCurrentDir.value.startsWith(`${result.directory}/`)
    ) {
      const slash = result.directory.lastIndexOf('/')
      mediaCurrentDir.value = slash === -1 ? '' : result.directory.slice(0, slash)
    }
    await refreshMedia()
  } catch (cause) {
    mediaError.value = contentDashboardErrorMessage(cause)
  } finally {
    mediaPending.value = false
  }
}

const mediaMoveOpen = ref(false)
const mediaMoveTarget = ref<{ path: string; directory: string } | null>(null)
const mediaMoveRefs = ref<string[]>([])
const mediaMoveChecking = ref(false)
const mediaMoving = ref(false)

async function executeMoveMedia(payload: { path: string; directory: string }, updateReferences: boolean) {
  mediaPending.value = true
  mediaMoving.value = true
  mediaError.value = ''
  try {
    const result = await api.moveMedia(
      mediaDestination.value,
      payload.path,
      payload.directory,
      updateReferences,
    )
    mediaMoveOpen.value = false
    mediaMoveTarget.value = null
    await refreshMedia()
    if (
      result.updatedDocuments?.length &&
      selectedPath.value &&
      result.updatedDocuments.includes(selectedPath.value) &&
      !isDirty.value
    ) {
      const refreshed = await api.getDocument(selectedPath.value)
      content.value = refreshed.content
      originalContent.value = refreshed.content
      previewContent.value = refreshed.content
      documentVersion.value = refreshed.version ?? ''
      fmVersion.value++
    }
  } catch (cause) {
    mediaError.value = contentDashboardErrorMessage(cause)
  } finally {
    mediaPending.value = false
    mediaMoving.value = false
  }
}

async function moveMediaFile(payload: { path: string; directory: string }) {
  const file = mediaFiles.value.find((entry) => entry.path === payload.path)
  if (!file) {
    await executeMoveMedia(payload, false)
    return
  }
  mediaMoveTarget.value = payload
  mediaMoveRefs.value = []
  mediaMoveChecking.value = true
  try {
    const { references } = await api.mediaReferences(file.url, file.path)
    mediaMoveChecking.value = false
    if (!references.length) {
      mediaMoveTarget.value = null
      await executeMoveMedia(payload, false)
      return
    }
    mediaMoveRefs.value = references
    mediaMoveOpen.value = true
  } catch {
    mediaMoveChecking.value = false
    mediaMoveTarget.value = null
    await executeMoveMedia(payload, false)
  }
}

async function uploadMediaFiles(files: File[], insertAfter = false, directory?: string) {
  if (!files.length) return
  mediaPending.value = true
  mediaError.value = ''
  let failure = ''
  let lastUploaded: ContentMediaFile | null = null
  const targetDir = directory ?? mediaCurrentDir.value
  for (const file of files) {
    try {
      const uploaded = await api.uploadMedia(file, {
        destination: mediaDestination.value,
        directory: targetDir,
      })
      lastUploaded = {
        path: uploaded.path,
        url: uploaded.url,
        size: uploaded.size,
        modified: new Date().toISOString(),
      }
    } catch (cause) {
      failure = contentDashboardErrorMessage(cause)
    }
  }
  await refreshMedia()
  if (failure) {
    mediaError.value = failure
    return
  }
  if (insertAfter && lastUploaded && canInsertMedia.value) {
    insertMedia(lastUploaded)
  }
}

async function copyMediaUrl(file: ContentMediaFile) {
  try {
    await navigator.clipboard.writeText(file.url)
    copiedMediaUrl.value = file.url
    clearTimeout(copiedMediaTimer)
    copiedMediaTimer = setTimeout(() => {
      copiedMediaUrl.value = ''
    }, 2000)
  } catch {
    copiedMediaUrl.value = ''
  }
}

function insertMedia(file: ContentMediaFile) {
  const name = fileName(file.path)
  if (mediaPick.value) {
    mediaOpen.value = false
    const pick = mediaPick.value
    mediaPick.value = null
    pick(file.url, name)
    return
  }
  if (isImagePath(file.path)) {
    pendingImageInsert.value = file
    pendingImageAlt.value = suggestImageAlt(file.path)
    pendingImageDecorative.value = false
    pendingImageTitle.value = ''
    return
  }
  mediaOpen.value = false
  insertSnippet(assetMarkdown(file))
  if (editorTab.value === 'preview' || editorTab.value === 'diff' || editorTab.value === 'history') {
    setTab('studio')
  }
}

function confirmImageInsert() {
  const file = pendingImageInsert.value
  if (!file) return
  pendingImageInsert.value = null
  mediaOpen.value = false
  insertSnippet(
    assetMarkdown(file, {
      alt: pendingImageAlt.value,
      decorative: pendingImageDecorative.value,
      title: pendingImageTitle.value,
    }),
  )
  if (editorTab.value === 'preview' || editorTab.value === 'diff' || editorTab.value === 'history') {
    setTab('studio')
  }
}

/** Opens the media library for a palette field; `set` receives the chosen file's URL. */
function pickImage(set: (url: string, name: string) => void) {
  mediaPick.value = set
  void openMedia()
}

/* ----------------------------- drop and paste ---------------------------- */

const uploading = ref(0)
/** What is being dragged over the editor: files to upload, or a palette block. */
const dragKind = ref<'files' | 'insert' | null>(null)
/** The cursor position when a palette drag began; kept if the editor loses focus. */
const dragRange = ref<{ start: number; end: number } | null>(null)

/** Uploads image files to the default destination and inserts them at the caret. */
async function uploadImages(files: File[]) {
  const images = files.filter((file) => file.type.startsWith('image/'))
  if (!images.length) return

  try {
    if (!mediaDestinations.value.length) {
      const listing = await api.listMedia()
      mediaDestinations.value = listing.destinations
      mediaDestination.value = listing.destination
    }
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
    return
  }

  const destination =
    mediaDestination.value ||
    mediaDestinations.value.find((entry) => entry.default)?.id ||
    ''
  for (const file of images) {
    uploading.value++
    try {
      const uploaded = await api.uploadMedia(file, { destination })
      insertSnippet(assetMarkdown({ url: uploaded.url, path: uploaded.path }))
    } catch (cause) {
      error.value = contentDashboardErrorMessage(cause)
    } finally {
      uploading.value--
    }
  }
}

function dragKindOf(event: DragEvent): 'files' | 'insert' | null {
  const types = event.dataTransfer?.types
  if (!types) return null
  if (types.includes('Files')) return 'files'
  if (hasDragPayload(types)) return 'insert'
  return null
}

function onDragEnter(event: DragEvent) {
  const kind = dragKindOf(event)
  if (!kind) return
  if (!dragKind.value && kind === 'insert') dragRange.value = editorSelection()
  dragKind.value = kind
}

function onDragOver(event: DragEvent) {
  const kind = dragKind.value ?? dragKindOf(event)
  if (!kind) return
  if (!dragKind.value) {
    if (kind === 'insert') dragRange.value = editorSelection()
    dragKind.value = kind
  }
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
}

/** A palette block dropped on the editor is inserted where the cursor was. */
function dropBlock(payload: NonNullable<ReturnType<typeof decodeDragPayload>>) {
  const range = dragRange.value ?? editorSelection()
  dragRange.value = null
  dropRange.value = range
  if (payload.kind === 'insert') {
    insertSnippet({ text: payload.text, caret: payload.caret })
    paletteOpen.value = false
    return
  }
  if (payload.kind === 'image') {
    paletteOpen.value = false
    pickImage((url, name) => {
      insertSnippet({ text: `![${name}](${url})`, caret: `![${name}](${url})`.length })
    })
    return
  }
  // Props need filling in: open the palette on that component; inserting uses
  // the saved drop position.
  paletteOpen.value = true
  void nextTick(() => paletteRef.value?.chooseByName(payload.name))
}

function onDrop(event: DragEvent) {
  const kind = dragKind.value ?? dragKindOf(event)
  dragKind.value = null
  if (kind === 'files') {
    const files = [...(event.dataTransfer?.files ?? [])]
    if (files.length) void uploadImages(files)
    return
  }
  if (kind !== 'insert') return
  const payload = decodeDragPayload(event.dataTransfer?.getData(DRAG_MIME))
  if (payload) dropBlock(payload)
}

function onDragLeave(event: DragEvent) {
  // Moving onto a child element is not leaving the editor.
  if (!event.currentTarget || !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
    dragKind.value = null
  }
}

/** A pasted image is uploaded; text on its own pastes as usual. */
function onPaste(event: ClipboardEvent) {
  const images = [...(event.clipboardData?.files ?? [])].filter((file) =>
    file.type.startsWith('image/'),
  )
  if (!images.length) return
  event.preventDefault()
  void uploadImages(images)
}

const mediaDeleteOpen = ref(false)
const mediaDeleteTarget = ref<ContentMediaFile | null>(null)
const mediaDeleteRefs = ref<string[]>([])
const mediaDeleteChecking = ref(false)
const mediaDeleting = ref(false)

async function promptDeleteMedia(file: ContentMediaFile) {
  mediaDeleteTarget.value = file
  mediaDeleteRefs.value = []
  mediaDeleteOpen.value = true
  mediaDeleteChecking.value = true
  try {
    mediaDeleteRefs.value = (await api.mediaReferences(file.url, file.path)).references
  } catch {
    mediaDeleteRefs.value = []
  } finally {
    mediaDeleteChecking.value = false
  }
}

async function confirmDeleteMedia() {
  const file = mediaDeleteTarget.value
  if (!file || mediaDeleting.value) return
  mediaDeleting.value = true
  mediaError.value = ''
  let failure = ''
  try {
    await api.deleteMedia(mediaDestination.value, file.path)
    mediaDeleteOpen.value = false
    mediaDeleteTarget.value = null
  } catch (cause) {
    failure = contentDashboardErrorMessage(cause)
  } finally {
    mediaDeleting.value = false
  }
  await refreshMedia()
  if (failure) mediaError.value = failure
}

/* --------------------------------- logout --------------------------------- */

async function logout() {
  if (isDirty.value && !window.confirm('Discard your unsaved changes and sign out?')) return
  await api.logout()
  clearNuxtData('content-dashboard-session')
  await navigateTo(`${adminPath}/login`)
}
</script>

<template>
  <AdminShell>
    <UDashboardGroup>
      <UDashboardSidebar
        v-model:open="sidebarOpen"
        collapsible
        resizable
        :default-size="20"
        :min-size="16"
        :max-size="28"
        :ui="{ footer: 'border-t border-default' }"
      >
        <template #header="{ collapsed }">
          <NuxtLink to="/" class="flex items-center gap-2.5 text-highlighted no-underline">
            <span class="grid size-7 shrink-0 place-items-center rounded-md bg-inverted text-inverted">
              <UIcon name="i-lucide-pen-line" class="size-4" aria-hidden="true" />
            </span>
            <span v-if="!collapsed" class="flex flex-col leading-none">
              <span class="text-sm font-semibold tracking-tight">Content dashboard</span>
              <span class="mt-0.5 text-[11px] text-muted">Content directory</span>
            </span>
          </NuxtLink>
        </template>

        <template #default="{ collapsed }">
          <UDashboardSearchButton :collapsed="collapsed" class="mb-3" />
          <AdminDocumentTree
            :documents="documents?.documents ?? []"
            :meta="documentMetas"
            :selected="selectedPath"
            :selected-folder="selectedFolder"
            :media-active="mediaPageOpen"
            :types="pageTypes"
            :loading="documentsStatus === 'pending'"
            :collapsed="collapsed"
            @select="selectDocument"
            @select-folder="selectFolder"
            @select-media="openMediaPage"
            @create="openCreate"
          />
        </template>

        <template #footer="{ collapsed }">
          <UButton
            icon="i-lucide-log-out"
            :label="collapsed ? undefined : 'Sign out'"
            color="neutral"
            variant="ghost"
            block
            :square="collapsed"
            @click="logout"
          />
        </template>
      </UDashboardSidebar>

      <UDashboardPanel id="content-editor" :ui="{ body: 'p-0 sm:p-0 gap-0 overflow-hidden' }">
        <template #header>
          <UDashboardNavbar
            :title="mediaPageOpen ? 'Media library' : (selectedPath ?? (selectedFolder !== null ? (selectedFolder || 'Root folder') : 'Content dashboard'))"
            :ui="{ left: 'min-w-0 flex-1', title: 'truncate', right: 'gap-1.5' }"
          >
            <template #leading>
              <UDashboardSidebarCollapse />
            </template>
            <template v-if="selectedPath && !mediaPageOpen" #trailing>
              <UBadge
                v-if="isDirty"
                color="warning"
                variant="subtle"
                size="md"
                icon="i-lucide-circle-dot"
                :ui="{ base: 'px-2.5 py-1.5 gap-1.5' }"
                class="hidden shrink-0 lg:inline-flex"
              >
                Unsaved
              </UBadge>
              <UBadge
                v-else
                color="neutral"
                variant="subtle"
                size="md"
                icon="i-lucide-check"
                :ui="{ base: 'px-2.5 py-1.5 gap-1.5' }"
                class="hidden shrink-0 lg:inline-flex"
              >
                Saved
              </UBadge>
            </template>
            <template #right>
              <UButton
                icon="i-lucide-plus"
                label="New"
                color="neutral"
                variant="outline"
                size="sm"
                aria-label="New document"
                :ui="{ label: 'hidden sm:inline' }"
                @click="openCreate"
              />
              <template v-if="selectedPath && !mediaPageOpen">
                <UButton
                  v-if="isDraft !== null"
                  :icon="isDraft ? 'i-lucide-eye-off' : 'i-lucide-eye'"
                  :label="isDraft ? 'Draft' : 'Published'"
                  size="sm"
                  :color="isDraft ? 'warning' : 'success'"
                  variant="subtle"
                  class="hidden lg:inline-flex"
                  :aria-pressed="isDraft === true"
                  @click="toggleDraft"
                />
                <USeparator orientation="vertical" class="mx-0.5 hidden h-4 lg:block" />
                <UTooltip :text="copied ? 'Copied' : 'Copy path'">
                  <UButton :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'" :color="copied ? 'success' : 'neutral'" variant="ghost" size="sm" class="hidden lg:inline-flex" aria-label="Copy the document path" @click="copyPath" />
                </UTooltip>
                <UTooltip text="Media library">
                  <UButton icon="i-lucide-image" color="neutral" variant="ghost" size="sm" class="hidden lg:inline-flex" aria-label="Open the media library" @click="openMedia" />
                </UTooltip>
                <UTooltip text="Rename or move">
                  <UButton icon="i-lucide-pencil" color="neutral" variant="ghost" size="sm" class="hidden lg:inline-flex" aria-label="Rename or move the document" @click="openRename" />
                </UTooltip>
                <UTooltip text="Duplicate">
                  <UButton icon="i-lucide-copy-plus" color="neutral" variant="ghost" size="sm" class="hidden lg:inline-flex" aria-label="Duplicate the document" @click="duplicateDocument(selectedPath)" />
                </UTooltip>
                <UTooltip text="Delete">
                  <UButton icon="i-lucide-trash-2" color="error" variant="ghost" size="sm" class="hidden lg:inline-flex" aria-label="Delete the document" @click="deleteOpen = true" />
                </UTooltip>
                <USeparator orientation="vertical" class="mx-0.5 hidden h-4 lg:block" />
                <UButton
                  icon="i-lucide-save"
                  label="Save"
                  size="sm"
                  :color="isDirty ? 'primary' : 'neutral'"
                  :variant="isDirty ? 'solid' : 'soft'"
                  :loading="saving"
                  :disabled="!isDirty || authorIncomplete"
                  aria-label="Save document"
                  :ui="{ label: 'hidden sm:inline' }"
                  @click="saveDocument()"
                />
                <UPopover v-model:open="commitOpen" :content="{ align: 'end' }">
                  <UTooltip text="Commit options">
                    <UButton icon="i-lucide-sliders-horizontal" color="neutral" variant="ghost" size="sm" aria-label="Commit options" />
                  </UTooltip>
                  <template #content>
                    <div class="w-72 space-y-3 p-3">
                      <UFormField label="Commit message" hint="Default: content: update <path>">
                        <UInput v-model="commitMessage" placeholder="content: update …" class="w-full" autocomplete="off" />
                      </UFormField>
                      <USwitch v-model="commitPush" label="Push after committing" />
                      <UFormField label="Author name" hint="Optional; the repository's Git user when both fields are empty">
                        <UInput v-model="authorName" class="w-full" autocomplete="off" />
                      </UFormField>
                      <UFormField label="Author email" :error="authorIncomplete ? 'Fill in both author fields, or leave both empty.' : undefined">
                        <UInput v-model="authorEmail" type="email" class="w-full" autocomplete="off" />
                      </UFormField>
                    </div>
                  </template>
                </UPopover>
              </template>
              <UDropdownMenu v-if="selectedPath && !mediaPageOpen" :items="documentMenuItems" :content="{ align: 'end' }">
                <UButton
                  icon="i-lucide-ellipsis-vertical"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  class="lg:hidden"
                  aria-label="More document actions"
                />
              </UDropdownMenu>
              <USeparator orientation="vertical" class="mx-0.5 hidden h-4 lg:block" />
              <UTooltip text="View public site">
                <UButton to="/" target="_blank" icon="i-lucide-arrow-up-right" color="neutral" variant="ghost" size="sm" class="hidden lg:inline-flex" aria-label="View the public site" />
              </UTooltip>
              <UColorModeButton size="sm" />
            </template>
          </UDashboardNavbar>

          <UDashboardToolbar v-if="selectedPath && !mediaPageOpen" :ui="{ root: 'min-h-10 py-1.5', left: 'flex-wrap gap-1', right: 'gap-1.5' }">
            <template #left>
              <UButton
                v-for="tab of ([
                  { value: 'studio', label: 'Studio', icon: 'i-lucide-layout-dashboard' },
                  { value: 'split', label: 'Split', icon: 'i-lucide-columns-2' },
                  { value: 'preview', label: 'Preview', icon: 'i-lucide-eye' },
                  { value: 'diff', label: 'Changes', icon: 'i-lucide-git-compare' },
                  { value: 'history', label: 'History', icon: 'i-lucide-history' },
                ] as const)"
                :key="tab.value"
                :icon="tab.icon"
                :label="tab.label"
                size="xs"
                :color="editorTab === tab.value ? 'primary' : 'neutral'"
                :variant="editorTab === tab.value ? 'soft' : 'ghost'"
                :aria-pressed="editorTab === tab.value"
                @click="setTab(tab.value)"
              />
            </template>
            <template #right>
              <UButton
                icon="i-lucide-image"
                label="Media"
                size="xs"
                color="neutral"
                variant="ghost"
                @click="openMedia"
              />
              <UButton
                icon="i-lucide-layout-template"
                :label="`${editableType.label} · ${layoutLabels[activeEditorLayout]}`"
                size="xs"
                :color="isTypeCustomized ? 'primary' : 'neutral'"
                :variant="isTypeCustomized ? 'soft' : 'ghost'"
                @click="layoutEditorOpen = true"
              />
              <AdminComponentPalette
                v-if="isMarkdown && (editorTab === 'studio' || editorTab === 'split' || editorTab === 'preview')"
                ref="paletteRef"
                v-model:open="paletteOpen"
                v-model:query="paletteQuery"
                :components="scopedPalette"
                :documents="documents?.documents ?? []"
                :frontmatter-keys="frontmatterKeys"
                :enabled="isMarkdown"
                :picking="mediaPicking"
                @insert="insertSnippet"
                @pick-image="pickImage"
              />
            </template>
          </UDashboardToolbar>
        </template>

        <template #body>
          <!-- Dedicated Media library workspace (Overview -> Media library) -->
          <div v-if="mediaPageOpen" id="content-dashboard-main" class="flex min-h-0 flex-1 flex-col overflow-hidden">
            <AdminMediaLibrary
              v-model:current-dir="mediaCurrentDir"
              mode="page"
              :files="mediaFiles"
              :directories="mediaDirectories"
              :destinations="mediaDestinations"
              :destination="mediaDestination"
              :max-size="mediaMaxSize"
              :truncated="mediaTruncated"
              :pending="mediaPending"
              :creating-folder="creatingMediaFolder"
              :error="mediaError"
              :copied-url="copiedMediaUrl"
              :has-storage-settings="Boolean(storageSettingsDoc)"
              @select-destination="selectMediaDestination"
              @create-folder="createMediaFolder"
              @rename-folder="renameMediaFolder"
              @delete-folder="deleteMediaFolder"
              @move-file="moveMediaFile"
              @upload="({ files, insertAfter, directory }) => uploadMediaFiles(files, insertAfter, directory)"
              @copy-url="copyMediaUrl"
              @delete="promptDeleteMedia"
              @open-storage-settings="openStorageSettingsFromMedia"
              @open-document="selectDocument"
            />
          </div>

          <!-- Folder collection overview (Kirby-style) -->
          <div v-else-if="!selectedPath && selectedFolder !== null" id="content-dashboard-main" class="min-h-0 flex-1 overflow-auto">
            <AdminCollectionView
              :folder="selectedFolder"
              :items="folderItems"
              :types="pageTypes"
              @open="selectDocument"
              @duplicate="duplicateDocument"
              @delete="deleteDocumentByPath"
              @create="openCreateInFolder"
            />
          </div>

          <!-- No document selected -->
          <div v-else-if="!selectedPath" id="content-dashboard-main" class="flex flex-1 flex-col items-center justify-center p-10">
            <UEmpty
              icon="i-lucide-file-pen-line"
              title="Nothing open yet"
              description="Pick a document in the sidebar to start editing, or create a new one."
              variant="naked"
              :actions="[{ icon: 'i-lucide-plus', label: 'New document', color: 'neutral', variant: 'outline', size: 'sm', onClick: openCreate }]"
            >
              <template #footer>
                <p class="text-xs text-dimmed tabular-nums">
                  {{ documentCount }} files indexed
                </p>
                <AdminSaveStatus v-if="saveResult || error" class="mt-4 w-full max-w-md text-left" :result="saveResult" :error="error" />
              </template>
            </UEmpty>
          </div>

          <!-- Editor for the selected document -->
          <div v-else id="content-dashboard-main" class="flex min-h-0 flex-1 flex-col">

            <!-- Adaptive Kirby-style Studio view -->
            <div
              v-if="editorTab === 'studio'"
              class="relative flex min-h-0 flex-1 flex-col"
              @dragenter.prevent="onDragEnter"
              @dragover.prevent="onDragOver"
              @dragleave.prevent="onDragLeave"
              @drop.prevent="onDrop"
            >
              <div
                v-if="dragKind"
                class="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-lg border-2 border-dashed border-primary bg-default/80"
              >
                <p class="text-sm font-medium text-highlighted">
                  {{ dragKind === 'files' ? 'Drop images to upload them' : 'Drop to insert at the cursor' }}
                </p>
              </div>
              <UAlert
                v-if="restoredCommit"
                color="warning"
                variant="soft"
                icon="i-lucide-history"
                :title="`Loaded revision ${restoredCommit} from history`"
                description="Review it, then save to restore that version."
                class="mx-4 mt-3"
              />
              <UAlert
                v-if="recovered"
                color="info"
                variant="soft"
                icon="i-lucide-file-clock"
                title="An unsaved draft was found"
                :description="`Saved in this browser on ${new Date(recovered.savedAt).toLocaleString()}.`"
                class="mx-4 mt-3"
              >
                <template #actions>
                  <UButton label="Restore draft" size="xs" color="info" variant="solid" @click="restoreDraft" />
                  <UButton label="Discard" size="xs" color="neutral" variant="ghost" @click="discardDraft" />
                </template>
              </UAlert>
              <AdminStudioView
                :content="content"
                :path="selectedPath"
                :layout="activeEditorLayout"
                :page-type="editableType"
                :components="scopedPalette"
                :components-scoped="isComponentsScoped"
                :documents="documents?.documents ?? []"
                :frontmatter-keys="frontmatterKeys"
                :collection="schema?.collection ?? null"
                :schema="schema?.fields ?? {}"
                :fm-version="fmVersion"
                :loading="loadingDocument"
                @update:content="(value: string) => (content = value)"
                @pick-media="pickImage"
                @media-settings-saved="onMediaSettingsSaved"
                @insert="insertSnippet"
                @open-layout="layoutEditorOpen = true"
                @save="saveDocument()"
                @paste="onPaste"
                @keydown="onEditorKeydown"
              />
              <footer class="flex items-center justify-between gap-3 border-t border-default px-4 py-2">
                <AdminSaveStatus v-if="saveResult || error" id="save-status" :result="saveResult" :error="error" class="min-w-0 flex-1" />
                <p v-else-if="uploading" class="flex items-center gap-1.5 text-[11px] text-dimmed whitespace-nowrap tabular-nums" role="status">
                  <UIcon name="i-lucide-loader-circle" class="size-3 motion-safe:animate-spin" aria-hidden="true" />
                  Uploading {{ uploading }} {{ uploading === 1 ? 'image' : 'images' }}…
                </p>
                <div v-else id="save-status" class="flex min-w-0 items-center gap-3 overflow-hidden text-[11px] text-dimmed whitespace-nowrap tabular-nums">
                  <span class="hidden items-center gap-1 sm:inline-flex">
                    <UKbd value="meta" size="sm" /><UKbd value="S" size="sm" />
                    <span class="ml-0.5">save</span>
                  </span>
                  <span>{{ content.length.toLocaleString() }} chars</span>
                  <span>{{ content.split('\n').length }} lines</span>
                </div>
                <span class="text-[11px] text-dimmed">{{ editableType.label }}</span>
              </footer>
            </div>

            <!-- Split & Preview: raw source alongside live preview, or full preview -->
            <div
              v-else-if="editorTab === 'split' || editorTab === 'preview'"
              ref="splitPane"
              class="flex min-h-0 flex-1"
            >
              <div
                v-if="editorTab !== 'preview'"
                class="relative flex min-h-0 min-w-0 flex-col"
                :class="editorTab === 'split' ? 'shrink-0' : 'flex-1'"
                :style="editorTab === 'split' ? { width: `${splitRatio * 100}%` } : undefined"
                @dragenter.prevent="onDragEnter"
                @dragover.prevent="onDragOver"
                @dragleave.prevent="onDragLeave"
                @drop.prevent="onDrop"
              >
                <div
                  v-if="dragKind"
                  class="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-lg border-2 border-dashed border-primary bg-default/80"
                >
                  <p class="text-sm font-medium text-highlighted">
                    {{ dragKind === 'files' ? 'Drop images to upload them' : 'Drop to insert at the cursor' }}
                  </p>
                </div>
                <UAlert
                  v-if="restoredCommit"
                  color="warning"
                  variant="soft"
                  icon="i-lucide-history"
                  :title="`Loaded revision ${restoredCommit} from history`"
                  description="Review it, then save to restore that version."
                  class="mx-4 mt-3"
                />
                <UAlert
                  v-if="recovered"
                  color="info"
                  variant="soft"
                  icon="i-lucide-file-clock"
                  title="An unsaved draft was found"
                  :description="`Saved in this browser on ${new Date(recovered.savedAt).toLocaleString()}.`"
                  class="mx-4 mt-3"
                >
                  <template #actions>
                    <UButton label="Restore draft" size="xs" color="info" variant="solid" @click="restoreDraft" />
                    <UButton label="Discard" size="xs" color="neutral" variant="ghost" @click="discardDraft" />
                  </template>
                </UAlert>
                <div
                  v-if="problems.length"
                  role="status"
                  class="border-b border-default px-4 py-2"
                >
                  <p class="mb-1 text-xs font-medium text-warning">
                    Markdown checks
                  </p>
                  <ul class="space-y-0.5">
                    <li v-for="(problem, index) of problems.slice(0, 5)" :key="`${problem.line}-${problem.kind}-${index}`">
                      <button
                        type="button"
                        class="text-left text-xs text-muted hover:text-default"
                        @click="focusLine(problem.line)"
                      >
                        <span class="text-dimmed tabular-nums">Line {{ problem.line }}</span>
                        {{ problem.message }}
                      </button>
                    </li>
                  </ul>
                  <p v-if="problems.length > 5" class="text-xs text-dimmed">
                    and {{ problems.length - 5 }} more
                  </p>
                </div>
                <label for="document-content" class="sr-only">Content of {{ selectedPath }}</label>
                <UTextarea
                  id="document-content"
                  v-model="content"
                  variant="none"
                  :rows="20"
                  :disabled="loadingDocument"
                  class="h-full w-full flex-1"
                  :ui="{ base: `h-full min-h-64 resize-none rounded-none px-5 py-4 font-mono text-[13px] leading-7 ${wrap ? '' : 'whitespace-pre overflow-x-auto'}` }"
                  aria-describedby="save-status"
                  spellcheck="false"
                  @paste="onPaste"
                  @keydown="onEditorKeydown"
                  @keydown.ctrl.s.prevent="saveDocument()"
                  @keydown.meta.s.prevent="saveDocument()"
                />
                <div v-if="loadingDocument" class="absolute inset-0 grid place-items-center bg-default/60">
                  <UIcon name="i-lucide-loader-circle" class="size-5 motion-safe:animate-spin text-muted" aria-hidden="true" />
                </div>
                <footer class="flex items-center justify-between gap-3 border-t border-default px-4 py-2">
                  <AdminSaveStatus v-if="saveResult || error" id="save-status" :result="saveResult" :error="error" class="min-w-0 flex-1" />
                  <p v-else-if="uploading" class="flex items-center gap-1.5 text-[11px] text-dimmed whitespace-nowrap tabular-nums" role="status">
                    <UIcon name="i-lucide-loader-circle" class="size-3 motion-safe:animate-spin" aria-hidden="true" />
                    Uploading {{ uploading }} {{ uploading === 1 ? 'image' : 'images' }}…
                  </p>
                  <div v-else id="save-status" class="flex min-w-0 items-center gap-3 overflow-hidden text-[11px] text-dimmed whitespace-nowrap tabular-nums">
                    <span class="hidden items-center gap-1 sm:inline-flex">
                      <UKbd value="meta" size="sm" /><UKbd value="S" size="sm" />
                      <span class="ml-0.5">save</span>
                    </span>
                    <span>{{ content.length.toLocaleString() }} chars</span>
                    <span>{{ content.split('\n').length }} lines</span>
                  </div>
                  <UTooltip :text="wrap ? 'Disable line wrapping' : 'Wrap long lines'">
                    <UButton
                      :icon="wrap ? 'i-lucide-wrap-text' : 'i-lucide-arrow-right'"
                      color="neutral"
                      variant="ghost"
                      size="xs"
                      class="shrink-0"
                      :aria-pressed="wrap"
                      aria-label="Toggle line wrapping"
                      @click="wrap = !wrap"
                    />
                  </UTooltip>
                </footer>
              </div>

              <div
                v-if="editorTab === 'split'"
                role="separator"
                tabindex="0"
                aria-orientation="vertical"
                aria-label="Resize the editor and the preview"
                :aria-valuenow="Math.round(splitRatio * 100)"
                aria-valuemin="20"
                aria-valuemax="80"
                class="relative w-px shrink-0 cursor-col-resize bg-(--ui-border) transition-colors hover:bg-primary focus-visible:bg-primary focus-visible:outline-none after:absolute after:inset-y-0 after:-inset-x-1.5"
                @pointerdown="startResize"
                @keydown="nudgeResize"
              />

              <div class="flex min-h-0 min-w-0 flex-1 flex-col">
                <AdminPreview :content="previewContent" :path="selectedPath" />
              </div>
            </div>

            <!-- Changes against the saved version -->
            <div v-else-if="editorTab === 'diff'" class="flex min-h-0 flex-1 flex-col">
              <AdminDiffView :original="originalContent" :current="content" />
            </div>

            <!-- History -->
            <div v-else class="min-h-0 flex-1 overflow-auto">
              <AdminHistoryPanel :path="selectedPath" @restore="restoreRevision" />
            </div>
          </div>
        </template>
      </UDashboardPanel>
    </UDashboardGroup>

    <!-- Global Command Palette (⌘K) -->
    <UDashboardSearch
      :groups="searchGroups"
      placeholder="Jump to a document, folder, or action…"
    />

    <!-- Safe Media Deletion modal with "Used in…" reference check -->
    <UModal
      v-model:open="mediaDeleteOpen"
      title="Delete media file"
      :description="mediaDeleteTarget?.path"
    >
      <template #body>
        <div class="space-y-3">
          <p v-if="mediaDeleteChecking" class="flex items-center gap-2 text-sm text-muted">
            <UIcon name="i-lucide-loader-circle" class="size-4 motion-safe:animate-spin" aria-hidden="true" />
            Checking if any documents reference this file…
          </p>
          <UAlert
            v-else-if="mediaDeleteRefs.length"
            color="warning"
            variant="soft"
            icon="i-lucide-triangle-alert"
            :title="`Referenced in ${mediaDeleteRefs.length} ${mediaDeleteRefs.length === 1 ? 'document' : 'documents'}`"
            description="Deleting this file may leave broken images or links on your site."
          />
          <ul v-if="mediaDeleteRefs.length" class="max-h-36 space-y-1 overflow-auto rounded-md border border-default bg-elevated/40 p-2 font-mono text-xs text-muted">
            <li v-for="refPath in mediaDeleteRefs" :key="refPath">{{ refPath }}</li>
          </ul>
          <p v-else-if="!mediaDeleteChecking" class="text-sm text-muted">
            No documents reference this file.
            {{ activeMediaDestinationInfo?.driver === 's3' ? 'It will be removed from the bucket.' : 'The deletion will be committed to Git.' }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="mediaDeleteOpen = false" />
          <UButton
            :label="mediaDeleteRefs.length ? 'Delete anyway' : 'Delete file'"
            color="error"
            :loading="mediaDeleting"
            @click="confirmDeleteMedia"
          />
        </div>
      </template>
    </UModal>

    <!-- Page layout studio -->
    <AdminLayoutEditor
      v-if="selectedPath"
      v-model:open="layoutEditorOpen"
      :page-type="editableType"
      :layout="activeEditorLayout"
      :customized="isTypeCustomized"
      :discovered-keys="discoveredKeys"
      :available-components="palette"
      @update:layout="updateActiveEditorLayout"
      @update:page-type="updateEditableType"
      @reset="resetEditableType"
    />

    <!-- Media move reference check modal -->
    <UModal
      v-model:open="mediaMoveOpen"
      title="Update links to moved file?"
      :description="mediaMoveTarget?.path"
    >
      <template #body>
        <div class="space-y-3">
          <UAlert
            color="warning"
            variant="soft"
            icon="i-lucide-triangle-alert"
            :title="`Referenced in ${mediaMoveRefs.length} ${mediaMoveRefs.length === 1 ? 'document' : 'documents'}`"
            description="Moving this asset changes its public URL. You can automatically update the links in those documents or move only the file."
          />
          <ul class="max-h-36 space-y-1 overflow-auto rounded-md border border-default bg-elevated/40 p-2 font-mono text-xs text-muted">
            <li v-for="refPath in mediaMoveRefs" :key="refPath">{{ refPath }}</li>
          </ul>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full flex-wrap justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="mediaMoveOpen = false; mediaMoveTarget = null" />
          <UButton
            label="Move without updating"
            color="neutral"
            variant="outline"
            :loading="mediaMoving"
            @click="mediaMoveTarget && executeMoveMedia(mediaMoveTarget, false)"
          />
          <UButton
            label="Move & update links"
            :loading="mediaMoving"
            @click="mediaMoveTarget && executeMoveMedia(mediaMoveTarget, true)"
          />
        </div>
      </template>
    </UModal>

    <!-- Create -->
    <UModal v-model:open="createOpen" title="New page" description="Create a root page or organise content inside an existing or new folder.">
      <template #body>
        <form id="create-document-form" class="space-y-3" @submit.prevent="createDocument">
          <UFormField label="Title" name="title">
            <UInput v-model="createTitle" placeholder="My new page" autocomplete="off" class="w-full" autofocus />
          </UFormField>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Template" name="template">
              <USelect v-model="createTemplate" :items="templateOptions" class="w-full" />
            </UFormField>
            <UFormField label="Location" name="location">
              <USelect
                v-model="createLocation"
                :items="locationOptions"
                class="w-full"
                @update:model-value="createLocationTouched = true"
              />
            </UFormField>
          </div>
          <UFormField
            v-if="createLocation === NEW_FOLDER_LOCATION"
            label="New folder name"
            name="newFolder"
            hint="Spaces become hyphens"
            required
          >
            <UInput
              v-model="createNewFolder"
              placeholder="e.g. Projects or Case Studies"
              autocomplete="off"
              class="w-full"
            />
          </UFormField>
          <UFormField label="File path" name="path" hint=".md .mdx .json .yml .yaml" required>
            <UInput v-model="createPath" placeholder="new.md" autocomplete="off" class="w-full font-mono text-xs" @input="createPathTouched = true" />
          </UFormField>
          <p v-if="createUrlPreview" class="text-xs text-muted">
            Public URL: <span class="rounded bg-elevated px-1 py-0.5 font-mono text-highlighted">{{ createUrlPreview }}</span>
          </p>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="createOpen = false" />
          <UButton label="Create" type="submit" form="create-document-form" :loading="creating" :disabled="!createPath.trim()" />
        </div>
      </template>
    </UModal>

    <!-- Media library -->
    <UModal
      v-model:open="mediaOpen"
      title="Media library"
      :description="mediaPick ? 'Choose or upload a file for this field.' : 'Upload to your server, R2, or S3 and insert directly into posts and pages.'"
      :ui="{ content: 'max-w-4xl' }"
    >
      <template #body>
        <!-- Image accessibility details step before inserting into Markdown -->
        <form
          v-if="pendingImageInsert"
          class="space-y-4"
          @submit.prevent="confirmImageInsert"
        >
          <div class="flex items-center gap-2">
            <UButton
              icon="i-lucide-arrow-left"
              label="Back to library"
              size="xs"
              color="neutral"
              variant="ghost"
              @click="pendingImageInsert = null"
            />
            <span class="truncate font-mono text-xs text-dimmed">{{ pendingImageInsert.path }}</span>
          </div>

          <div class="grid gap-5 sm:grid-cols-5">
            <div class="flex items-center justify-center overflow-hidden rounded-lg border border-default bg-elevated/50 p-3 sm:col-span-2">
              <img
                :src="pendingImageInsert.url"
                :alt="pendingImageDecorative ? '' : pendingImageAlt"
                class="max-h-56 w-auto max-w-full rounded object-contain"
              >
            </div>

            <div class="space-y-3.5 sm:col-span-3">
              <UFormField
                label="Alt text"
                help="Describe what the image shows for screen readers and when it cannot load."
              >
                <UInput
                  v-model="pendingImageAlt"
                  :disabled="pendingImageDecorative"
                  placeholder="Describe the image…"
                  class="w-full"
                  autofocus
                />
              </UFormField>

              <USwitch
                v-model="pendingImageDecorative"
                label="Decorative image"
                description="Leaves alt text empty so screen readers skip it."
              />

              <UFormField
                label="Title / caption"
                hint="Optional"
              >
                <UInput
                  v-model="pendingImageTitle"
                  placeholder="Optional tooltip or caption"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>

          <div class="flex items-center justify-between gap-2 border-t border-default pt-3">
            <span class="truncate font-mono text-[11px] text-dimmed">
              {{ assetMarkdown(pendingImageInsert, { alt: pendingImageAlt, decorative: pendingImageDecorative, title: pendingImageTitle }).text }}
            </span>
            <div class="flex shrink-0 items-center gap-2">
              <UButton label="Cancel" color="neutral" variant="ghost" size="sm" @click="pendingImageInsert = null" />
              <UButton type="submit" icon="i-lucide-plus" label="Insert image" size="sm" />
            </div>
          </div>
        </form>

        <AdminMediaLibrary
          v-else
          v-model:current-dir="mediaCurrentDir"
          mode="picker"
          :files="mediaFiles"
          :directories="mediaDirectories"
          :destinations="mediaDestinations"
          :destination="mediaDestination"
          :max-size="mediaMaxSize"
          :truncated="mediaTruncated"
          :pending="mediaPending"
          :creating-folder="creatingMediaFolder"
          :error="mediaError"
          :can-insert="canInsertMedia"
          :picking="mediaPicking"
          :copied-url="copiedMediaUrl"
          @select-destination="selectMediaDestination"
          @create-folder="createMediaFolder"
          @rename-folder="renameMediaFolder"
          @delete-folder="deleteMediaFolder"
          @move-file="moveMediaFile"
          @upload="({ files, insertAfter, directory }) => uploadMediaFiles(files, insertAfter, directory)"
          @insert="insertMedia"
          @copy-url="copyMediaUrl"
          @delete="promptDeleteMedia"
        />
      </template>
    </UModal>

    <!-- Conflict: the file changed on disk after it was opened -->
    <UModal
      v-model:open="conflictOpen"
      title="This file changed on disk"
      description="It was saved after you opened it, so your version is out of date."
    >
      <template #body>
        <p class="text-sm text-default">
          Nothing is written until you save. Compare first if you are not sure which version to keep.
        </p>
      </template>
      <template #footer>
        <div class="flex w-full flex-wrap justify-end gap-2">
          <UButton label="Compare" icon="i-lucide-git-compare" color="neutral" variant="outline" @click="compareWithDisk" />
          <UButton label="Take the file from disk" color="neutral" variant="soft" @click="takeDiskVersion" />
          <UButton label="Keep mine and overwrite" color="warning" @click="overwriteWithMine" />
        </div>
      </template>
    </UModal>

    <!-- Rename -->
    <UModal v-model:open="renameOpen" title="Rename document" :description="selectedPath ?? undefined">
      <template #body>
        <form id="rename-document-form" class="space-y-2" @submit.prevent="renameDocument">
          <UFormField label="New path" name="to" required>
            <UInput v-model="renameTo" autocomplete="off" class="w-full" />
          </UFormField>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="renameOpen = false" />
          <UButton label="Rename" type="submit" form="rename-document-form" :loading="renaming" :disabled="!renameTo.trim()" />
        </div>
      </template>
    </UModal>

    <!-- Delete -->
    <UModal v-model:open="deleteOpen" title="Delete document">
      <template #body>
        <p class="text-sm text-default">
          Delete <span class="rounded bg-elevated px-1 py-0.5 font-mono">{{ selectedPath }}</span>?
        </p>
        <p class="mt-2 text-sm text-muted">
          The file is removed and the deletion is committed to Git. It cannot be undone from the dashboard.
        </p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="deleteOpen = false" />
          <UButton label="Delete" color="error" :loading="deleting" @click="deleteDocument" />
        </div>
      </template>
    </UModal>
  </AdminShell>
</template>
