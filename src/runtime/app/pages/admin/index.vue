<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, onScopeDispose, ref, watch } from 'vue'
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
import type { ContentDashboardSaveResult, ContentMediaDestination, ContentMediaFile } from '../../composables/useContentDashboardApi'
import { contentDashboardErrorMessage, formatBytes, useContentDashboardApi } from '../../composables/useContentDashboardApi'
import type { PaletteComponent } from '../../utils/palette'
import {
  matchPageType,
  slugifyTitle,
  starterDocument,
  type ResolvedPageType,
  type TemplateValues,
} from '../../utils/page-types'
import { findMdcProblems } from '../../utils/mdc'
import {
  assetIcon,
  assetMarkdown,
  fileExtension,
  fileName,
  isImagePath,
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

type EditorTab = 'write' | 'split' | 'preview' | 'diff' | 'frontmatter' | 'history'
type Layout = 'write' | 'split' | 'preview'

const LAYOUT_KEY = 'nuxt-content-dashboard:layout'
const SPLIT_KEY = 'nuxt-content-dashboard:split'

/** The writing layout the editor returns to when a document is opened. */
const layout = ref<Layout>('split')
const editorTab = ref<EditorTab>('split')
/** Width of the editor column in split view, as a fraction of the pane. */
const splitRatio = ref(0.5)
const splitPane = ref<HTMLElement | null>(null)

function setTab(tab: EditorTab) {
  editorTab.value = tab
  if (tab !== 'diff' && tab !== 'frontmatter' && tab !== 'history') {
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
/** Lets a dropped component open its form in the palette. */
const paletteRef = ref<{ chooseByName: (name: string) => void } | null>(null)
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

/** The editor's current selection, clamped to the document. */
function editorSelection(): { start: number; end: number } {
  const textarea = document.getElementById('document-content') as HTMLTextAreaElement | null
  const length = content.value.length
  const start = Math.max(0, Math.min(textarea?.selectionStart ?? length, length))
  const end = Math.max(start, Math.min(textarea?.selectionEnd ?? length, length))
  return { start, end }
}

/**
 * A `/` typed at the start of a line opens the palette; the text after it
 * filters the list, and choosing an entry replaces the whole `/text`.
 */
function detectSlashCommand() {
  if (!import.meta.client) return
  const textarea = document.getElementById('document-content') as HTMLTextAreaElement | null
  if (!textarea || document.activeElement !== textarea) return

  const caret = textarea.selectionStart
  const match = /(?:^|\n)\/([\w-]*)$/.exec(content.value.slice(0, caret))
  if (match) {
    const typed = match[1] ?? ''
    paletteQuery.value = typed
    paletteRange.value = { start: caret - typed.length - 1, end: caret }
    paletteOpen.value = true
  } else if (paletteOpen.value) {
    paletteOpen.value = false
  }
}

/** Inserts palette text at the drop point, the slash command or the caret. */
function insertSnippet({ text, caret }: { text: string; caret: number }) {
  const textarea = document.getElementById('document-content') as HTMLTextAreaElement | null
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

  const position = before.length + lead.length + caret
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
/** Page type of the open document, from its path. */
const activeType = computed(() => matchPageType(selectedPath.value ?? '', pageTypes))

const createOpen = ref(false)
const createTitle = ref('')
const createPath = ref('')
const createPathTouched = ref(false)
const createTemplate = ref('page')
const creating = ref(false)
const renameOpen = ref(false)
const renameTo = ref('')
const renaming = ref(false)
const deleteOpen = ref(false)
const deleting = ref(false)

const isDirty = computed(() => selectedPath.value !== null && content.value !== originalContent.value)
const documentCount = computed(() => documents.value?.documents.length ?? 0)

useSeoMeta({ title: 'Content dashboard' })
useHead({
  htmlAttrs: { class: 'nuxt-content-dashboard-page' },
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
})

async function selectDocument(path: string, line?: number) {
  if (isDirty.value && !window.confirm('Discard your unsaved changes?')) return
  // On mobile the sidebar is a slideover: close it once a file is picked.
  sidebarOpen.value = false
  saveResult.value = null
  error.value = ''
  restoredCommit.value = ''
  paletteOpen.value = false
  paletteRange.value = null
  editorTab.value = layout.value
  loadingDocument.value = true
  try {
    const document = await api.getDocument(path)
    selectedPath.value = document.path
    content.value = document.content
    originalContent.value = document.content
    previewContent.value = document.content
    documentVersion.value = document.version ?? ''
    fmVersion.value++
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

const suggestedPath = computed(() => {
  const starter = createType.value
    ? starterDocument(createType.value, createValues.value)
    : null
  if (starter) return starter.path
  const slug = createValues.value.slug
  if (createTemplate.value === 'blog') return `blog/${slug}.md`
  if (createTemplate.value === 'data') return `data/${slug}.json`
  if (createTemplate.value === 'blank') return `${slug}.md`
  return `pages/${slug}.md`
})

watch(suggestedPath, (value) => {
  if (!createPathTouched.value) createPath.value = value
})

function openCreate() {
  createTitle.value = ''
  createPathTouched.value = false
  createTemplate.value = templateOptions.value[0]?.value ?? 'blank'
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
    case 'page':
      return `---\ntitle: ${JSON.stringify(title)}\ndescription: ''\n---\n\n# ${title}\n\n`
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
  setTab('write')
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

  // Restore the writing layout; a first visit on a narrow screen starts with
  // the editor alone, because a split view would leave no room to write.
  const storedLayout = window.localStorage.getItem(LAYOUT_KEY)
  const storedSplit = Number(window.localStorage.getItem(SPLIT_KEY))
  if (storedLayout === 'write' || storedLayout === 'split' || storedLayout === 'preview') {
    layout.value = storedLayout
  } else if (window.innerWidth < 1024) {
    layout.value = 'write'
  }
  if (storedSplit >= 0.2 && storedSplit <= 0.8) splitRatio.value = storedSplit
  editorTab.value = layout.value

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

const mediaOpen = ref(false)
const mediaFiles = ref<ContentMediaFile[]>([])
const mediaDestinations = ref<ContentMediaDestination[]>([])
const mediaDestination = ref('')
const mediaFolder = ref('')
const mediaMaxSize = ref(0)
const mediaTruncated = ref(false)
const mediaPending = ref(false)
const mediaError = ref('')
/** Filter typed in the media library; matches paths. */
const mediaSearch = ref('')
const mediaInput = ref<HTMLInputElement | null>(null)
/** Set while the palette waits for a file: the media library fills a prop instead of the document. */
const mediaPick = ref<((url: string, name: string) => void) | null>(null)
const mediaPicking = computed(() => mediaOpen.value && mediaPick.value !== null)

// Closing the library without choosing leaves nothing waiting for a file.
watch(mediaOpen, (value) => {
  if (!value) mediaPick.value = null
})

const mediaDestinationItems = computed(() =>
  mediaDestinations.value.map((destination) => ({
    label: destination.label,
    value: destination.id,
  })),
)

/** The files the library shows: filtered by the search box, in path order. */
const mediaFiltered = computed(() => {
  const needle = mediaSearch.value.trim().toLowerCase()
  if (!needle) return mediaFiles.value
  return mediaFiles.value.filter((file) => file.path.toLowerCase().includes(needle))
})

/** "3 files", or "2 of 5 files" while a filter is active. */
const mediaCountLabel = computed(() => {
  const total = mediaFiles.value.length
  const shown = mediaFiltered.value.length
  const noun = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`
  return shown === total ? noun(total) : `${shown} of ${noun(total)}`
})

async function refreshMedia() {
  mediaPending.value = true
  mediaError.value = ''
  try {
    const listing = await api.listMedia(mediaDestination.value || undefined)
    mediaDestinations.value = listing.destinations
    mediaDestination.value = listing.destination
    mediaFiles.value = listing.media
    mediaMaxSize.value = listing.maxSize
    mediaTruncated.value = listing.truncated
  } catch (cause) {
    // Never show another destination's files under a destination that failed
    // to list (for example an S3 bucket whose credentials are missing).
    mediaFiles.value = []
    mediaTruncated.value = false
    mediaError.value = contentDashboardErrorMessage(cause)
  } finally {
    mediaPending.value = false
  }
}

async function openMedia() {
  mediaSearch.value = ''
  mediaOpen.value = true
  await refreshMedia()
}

async function onMediaPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  // The list refresh clears the error slot, so an upload failure is re-applied.
  let failure = ''
  for (const file of files) {
    try {
      await api.uploadMedia(file, {
        destination: mediaDestination.value,
        directory: mediaFolder.value.trim(),
      })
    } catch (cause) {
      failure = contentDashboardErrorMessage(cause)
    }
  }
  await refreshMedia()
  if (failure) mediaError.value = failure
}

function insertMedia(file: ContentMediaFile) {
  mediaOpen.value = false
  const name = fileName(file.path)
  if (mediaPick.value) {
    const pick = mediaPick.value
    mediaPick.value = null
    pick(file.url, name)
    return
  }
  insertSnippet(assetMarkdown(file))
  setTab('write')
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
    mediaDestinations.value.find((entry) => entry.default)?.id ??
    mediaDestination.value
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

async function deleteMedia(file: ContentMediaFile) {
  const driver = mediaDestinations.value.find(
    (destination) => destination.id === mediaDestination.value,
  )?.driver
  const note =
    driver === 's3'
      ? 'The file is deleted from the bucket.'
      : 'The deletion is committed to Git.'
  if (!window.confirm(`Delete ${file.path}? ${note}`)) return
  mediaError.value = ''
  let failure = ''
  try {
    await api.deleteMedia(mediaDestination.value, file.path)
  } catch (cause) {
    failure = contentDashboardErrorMessage(cause)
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
    <UDashboardGroup storage="local">
      <UDashboardSidebar
        v-model:open="sidebarOpen"
        collapsible
        resizable
        :default-size="18"
        :min-size="14"
        :max-size="26"
        :ui="{ footer: 'border-t border-default' }"
      >
        <template #header="{ collapsed }">
          <NuxtLink to="/" class="flex items-center gap-2.5 text-highlighted no-underline">
            <span class="grid size-7 shrink-0 place-items-center rounded-md bg-inverted text-inverted">
              <UIcon name="i-lucide-pen-line" class="size-4" aria-hidden="true" />
            </span>
            <span v-if="!collapsed" class="flex flex-col leading-none">
              <span class="text-sm font-semibold tracking-tight">Content dashboard</span>
              <span class="mt-0.5 font-mono text-[10px] tracking-wider text-muted uppercase">content directory</span>
            </span>
          </NuxtLink>
        </template>

        <template #default="{ collapsed }">
          <AdminDocumentTree
            :documents="documents?.documents ?? []"
            :selected="selectedPath"
            :loading="documentsStatus === 'pending'"
            :collapsed="collapsed"
            @select="selectDocument"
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
          <UDashboardNavbar :title="selectedPath ?? 'Content dashboard'" :ui="{ right: 'flex flex-wrap items-center justify-end gap-1' }">
            <template #leading>
              <UDashboardSidebarCollapse />
            </template>
            <template #right>
              <UButton icon="i-lucide-plus" label="New" color="neutral" variant="outline" size="sm" @click="openCreate" />
              <template v-if="selectedPath">
                <UBadge v-if="isDirty" color="warning" variant="subtle" size="sm" icon="i-lucide-circle-dot">
                  Unsaved
                </UBadge>
                <UBadge v-else color="neutral" variant="subtle" size="sm" icon="i-lucide-check">
                  Saved
                </UBadge>
                <UButton
                  v-if="isDraft !== null"
                  :icon="isDraft ? 'i-lucide-eye-off' : 'i-lucide-eye'"
                  :label="isDraft ? 'Draft' : 'Published'"
                  size="sm"
                  :color="isDraft ? 'warning' : 'success'"
                  variant="subtle"
                  :aria-pressed="isDraft === true"
                  @click="toggleDraft"
                />
                <UTooltip :text="copied ? 'Copied' : 'Copy path'">
                  <UButton :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'" :color="copied ? 'success' : 'neutral'" variant="ghost" size="sm" aria-label="Copy the document path" @click="copyPath" />
                </UTooltip>
                <UTooltip text="Media library">
                  <UButton icon="i-lucide-image" color="neutral" variant="ghost" size="sm" aria-label="Open the media library" @click="openMedia" />
                </UTooltip>
                <UTooltip text="Rename or move">
                  <UButton icon="i-lucide-pencil" color="neutral" variant="ghost" size="sm" aria-label="Rename or move the document" @click="openRename" />
                </UTooltip>
                <UTooltip text="Delete">
                  <UButton icon="i-lucide-trash-2" color="error" variant="ghost" size="sm" aria-label="Delete the document" @click="deleteOpen = true" />
                </UTooltip>
                <UButton
                  icon="i-lucide-save"
                  label="Save"
                  size="sm"
                  :loading="saving"
                  :disabled="!isDirty || authorIncomplete"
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
              <USeparator orientation="vertical" class="mx-1 h-5" />
              <UButton to="/" target="_blank" icon="i-lucide-arrow-up-right" color="neutral" variant="ghost" size="sm" aria-label="View the public site" />
              <UColorModeButton size="sm" />
            </template>
          </UDashboardNavbar>
        </template>

        <template #body>
          <!-- No document selected -->
          <div v-if="!selectedPath" id="content-dashboard-main" class="flex flex-1 flex-col items-center justify-center gap-4 p-10 text-center">
            <div class="relative grid size-14 place-items-center rounded-full border border-default bg-elevated">
              <UIcon name="i-lucide-file-pen-line" class="size-6 text-muted" aria-hidden="true" />
              <span class="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-inverted text-inverted">
                <UIcon name="i-lucide-git-commit-horizontal" class="size-3" aria-hidden="true" />
              </span>
            </div>
            <div>
              <p class="text-sm font-medium text-highlighted">Nothing open yet</p>
              <p class="mt-1 max-w-xs text-sm text-muted">
                Pick a document in the sidebar to start editing, or create a new one.
              </p>
            </div>
            <p class="font-mono text-[11px] tracking-wider text-dimmed uppercase">{{ documentCount }} files indexed</p>
            <UButton icon="i-lucide-plus" label="New document" variant="outline" color="neutral" size="sm" @click="openCreate" />
            <AdminSaveStatus v-if="saveResult || error" class="w-full max-w-md text-left" :result="saveResult" :error="error" />
          </div>

          <!-- Editor for the selected document -->
          <div v-else id="content-dashboard-main" class="flex min-h-0 flex-1 flex-col">
            <div class="flex flex-wrap items-center gap-1 border-b border-default px-3 py-1.5">
              <UButton
                v-for="tab of ([
                  { value: 'write', label: 'Write', icon: 'i-lucide-pencil' },
                  { value: 'split', label: 'Split', icon: 'i-lucide-columns-2' },
                  { value: 'preview', label: 'Preview', icon: 'i-lucide-eye' },
                  { value: 'diff', label: 'Changes', icon: 'i-lucide-git-compare' },
                  { value: 'frontmatter', label: 'Frontmatter', icon: 'i-lucide-list-tree' },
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
              <AdminComponentPalette
                ref="paletteRef"
                v-model:open="paletteOpen"
                v-model:query="paletteQuery"
                :components="palette"
                :enabled="isMarkdown"
                :picking="mediaPicking"
                class="ml-auto"
                @insert="insertSnippet"
                @pick-image="pickImage"
              />
            </div>

            <!-- Write, Split, Preview: the editor, the preview, or both side by side -->
            <div
              v-if="editorTab === 'write' || editorTab === 'split' || editorTab === 'preview'"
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
                  <p class="mb-1 font-mono text-[10px] tracking-wider text-warning uppercase">
                    Markdown checks
                  </p>
                  <ul class="space-y-0.5">
                    <li v-for="(problem, index) of problems.slice(0, 5)" :key="`${problem.line}-${problem.kind}-${index}`">
                      <button
                        type="button"
                        class="text-left text-xs text-muted hover:text-default"
                        @click="focusLine(problem.line)"
                      >
                        <span class="font-mono text-dimmed">Line {{ problem.line }}</span>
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
                  :rows="20"
                  :disabled="loadingDocument"
                  class="h-full w-full flex-1"
                  :ui="{ base: `h-full min-h-64 resize-none rounded-none border-0 px-5 py-4 font-mono text-[13px] leading-7 focus-visible:ring-0 ${wrap ? '' : 'whitespace-pre overflow-x-auto'}` }"
                  aria-describedby="save-status"
                  spellcheck="false"
                  @paste="onPaste"
                  @keydown.ctrl.s.prevent="saveDocument()"
                  @keydown.meta.s.prevent="saveDocument()"
                />
                <div v-if="loadingDocument" class="absolute inset-0 grid place-items-center bg-default/60">
                  <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-muted" aria-hidden="true" />
                </div>
                <footer class="flex flex-wrap items-center justify-between gap-3 border-t border-default px-4 py-2.5">
                  <AdminSaveStatus id="save-status" :result="saveResult" :error="error" />
                  <p v-if="uploading" class="flex items-center gap-1.5 font-mono text-[11px] text-dimmed" role="status">
                    <UIcon name="i-lucide-loader-circle" class="size-3 animate-spin" aria-hidden="true" />
                    Uploading {{ uploading }} {{ uploading === 1 ? 'image' : 'images' }}…
                  </p>
                  <div v-else-if="!saveResult && !error" class="flex items-center gap-4 font-mono text-[11px] text-dimmed">
                    <span class="flex items-center gap-1.5">
                      <UKbd value="meta" size="sm" /><UKbd value="S" size="sm" />
                      <span class="ml-1">save</span>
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
                class="w-1.5 shrink-0 cursor-col-resize border-x border-default bg-default transition-colors hover:bg-elevated focus-visible:bg-elevated focus-visible:outline-none"
                @pointerdown="startResize"
                @keydown="nudgeResize"
              />

              <div v-if="editorTab !== 'write'" class="flex min-h-0 min-w-0 flex-1 flex-col">
                <AdminPreview :content="previewContent" :path="selectedPath" />
              </div>
            </div>

            <!-- Changes against the saved version -->
            <div v-else-if="editorTab === 'diff'" class="flex min-h-0 flex-1 flex-col">
              <AdminDiffView :original="originalContent" :current="content" />
            </div>

            <!-- Frontmatter -->
            <div v-else-if="editorTab === 'frontmatter'" class="min-h-0 flex-1 overflow-auto">
              <AdminFrontmatterEditor
                :key="`${selectedPath}-${fmVersion}`"
                :content="content"
                :path="selectedPath"
                :collection="schema?.collection ?? null"
                :schema="schema?.fields ?? {}"
                :fields="activeType?.fields"
                :layout="activeType?.layout"
                @update:content="(value: string) => (content = value)"
                @pick-media="pickImage"
              />
            </div>

            <!-- History -->
            <div v-else class="min-h-0 flex-1 overflow-auto">
              <AdminHistoryPanel :path="selectedPath" @restore="restoreRevision" />
            </div>
          </div>
        </template>
      </UDashboardPanel>
    </UDashboardGroup>

    <!-- Create -->
    <UModal v-model:open="createOpen" title="New page" description="Create a file in the content directory.">
      <template #body>
        <form id="create-document-form" class="space-y-3" @submit.prevent="createDocument">
          <UFormField label="Title" name="title">
            <UInput v-model="createTitle" placeholder="My new page" autocomplete="off" class="w-full" autofocus />
          </UFormField>
          <UFormField label="Template" name="template">
            <USelect v-model="createTemplate" :items="templateOptions" class="w-full" />
          </UFormField>
          <UFormField label="File path" name="path" hint=".md .mdx .json .yml .yaml" required>
            <UInput v-model="createPath" placeholder="pages/my-new-page.md" autocomplete="off" class="w-full" @input="createPathTouched = true" />
          </UFormField>
          <p class="text-xs text-muted">Templates add starter content; the path is a suggestion you can edit.</p>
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
      :description="mediaPick ? 'Choose a file for this field.' : 'Browse uploads and insert them into the document.'"
      :ui="{ content: 'max-w-4xl' }"
    >
      <template #body>
        <UAlert v-if="mediaError" color="error" variant="soft" icon="i-lucide-triangle-alert" :title="mediaError" class="mb-3 [overflow-wrap:anywhere]" />
        <div class="mb-2 flex flex-wrap items-center gap-2">
          <input ref="mediaInput" type="file" multiple class="hidden" @change="onMediaPicked">
          <UButton icon="i-lucide-upload" label="Upload files" size="sm" :loading="mediaPending" @click="mediaInput?.click()" />
          <USelect
            v-if="mediaDestinationItems.length > 1"
            v-model="mediaDestination"
            :items="mediaDestinationItems"
            size="sm"
            class="w-44"
            aria-label="Destination"
            @update:model-value="refreshMedia"
          />
          <UInput
            v-model="mediaFolder"
            placeholder="Folder (optional)"
            size="sm"
            class="w-40"
            aria-label="Folder inside the destination"
            autocomplete="off"
          />
          <UInput
            v-model="mediaSearch"
            icon="i-lucide-search"
            placeholder="Filter files…"
            size="sm"
            class="ms-auto w-48"
            aria-label="Filter media files"
            autocomplete="off"
          />
        </div>
        <p class="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <span v-if="mediaMaxSize">Images, PDF and media, up to {{ formatBytes(mediaMaxSize) }} each.</span>
          <span v-if="mediaFiles.length" class="font-mono text-[11px] text-dimmed">
            {{ mediaCountLabel }}
          </span>
        </p>
        <p v-if="mediaPending" class="flex items-center gap-2 py-6 text-sm text-muted">
          <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" aria-hidden="true" />
          Loading media…
        </p>
        <div v-else-if="!mediaFiles.length" class="flex flex-col items-center gap-1.5 py-10 text-center">
          <UIcon name="i-lucide-image-plus" class="size-8 text-dimmed" aria-hidden="true" />
          <p class="text-sm font-medium text-highlighted">No media files here yet</p>
          <p class="text-xs text-muted">Upload files to use them in your documents.</p>
        </div>
        <p v-else-if="!mediaFiltered.length" class="py-8 text-center text-sm text-muted">
          No files match “{{ mediaSearch }}”.
        </p>
        <ul v-else class="grid max-h-[52dvh] grid-cols-2 gap-3 overflow-auto pe-1 sm:grid-cols-3 lg:grid-cols-4">
          <li
            v-for="file in mediaFiltered"
            :key="file.path"
            class="group flex flex-col overflow-hidden rounded-lg border border-default bg-default"
          >
            <button
              type="button"
              class="relative block aspect-[4/3] w-full overflow-hidden bg-elevated text-muted disabled:cursor-not-allowed disabled:opacity-60"
              :aria-label="`${mediaPick ? 'Use' : 'Insert'} ${fileName(file.path)}`"
              :disabled="!selectedPath && !mediaPick"
              :title="file.path"
              @click="insertMedia(file)"
            >
              <img v-if="isImagePath(file.path)" :src="file.url" alt="" loading="lazy" class="size-full object-cover">
              <span v-else class="flex size-full flex-col items-center justify-center gap-1.5">
                <UIcon :name="assetIcon(file.path)" class="size-8" aria-hidden="true" />
                <span class="font-mono text-[10px] tracking-wider text-dimmed uppercase">{{ fileExtension(file.path) || 'file' }}</span>
              </span>
              <span class="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-inverted/80 px-2 py-1 text-[11px] font-medium text-inverted opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                <UIcon :name="mediaPick ? 'i-lucide-corner-down-left' : 'i-lucide-plus'" class="size-3" aria-hidden="true" />
                {{ mediaPick ? 'Use' : 'Insert' }}
              </span>
            </button>
            <div class="flex items-center gap-1 px-2 py-1.5">
              <div class="min-w-0 flex-1">
                <p class="truncate font-mono text-[11px]" :title="file.path">{{ fileName(file.path) }}</p>
                <p class="truncate text-[10px] text-dimmed">
                  <template v-if="file.path.includes('/')">{{ file.path.slice(0, file.path.lastIndexOf('/')) }} · </template>{{ formatBytes(file.size) }}
                </p>
              </div>
              <UButton icon="i-lucide-trash-2" size="xs" color="error" variant="ghost" :aria-label="`Delete ${file.path}`" @click="deleteMedia(file)" />
            </div>
          </li>
        </ul>
        <p v-if="mediaTruncated" class="mt-2 text-xs text-muted">Only the first 10,000 files are listed.</p>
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
