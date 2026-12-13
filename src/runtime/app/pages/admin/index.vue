<script setup lang="ts">
import { computed, ref, watch } from 'vue'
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
import {
  contentDashboardErrorMessage,
  useContentDashboardApi,
} from '../../composables/useContentDashboardApi'
import type { ContentDashboardSaveResult } from '../../composables/useContentDashboardApi'

defineOptions({ name: 'ContentDashboardPage' })
definePageMeta({ layout: 'admin' })

const { adminPath } = useRuntimeConfig().public.contentDashboard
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

const selectedPath = ref<string | null>(null)
const content = ref('')
const originalContent = ref('')
const loadingDocument = ref(false)
const saving = ref(false)
const saveResult = ref<ContentDashboardSaveResult | null>(null)
const error = ref('')

const createOpen = ref(false)
const createPath = ref('')
const creating = ref(false)
const renameOpen = ref(false)
const renameTo = ref('')
const renaming = ref(false)
const deleteOpen = ref(false)
const deleting = ref(false)

const isDirty = computed(
  () => selectedPath.value !== null && content.value !== originalContent.value,
)

useSeoMeta({ title: 'Content dashboard' })
useHead({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

async function selectDocument(path: string) {
  saveResult.value = null
  error.value = ''
  loadingDocument.value = true
  try {
    const document = await api.getDocument(path)
    selectedPath.value = document.path
    content.value = document.content
    originalContent.value = document.content
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  } finally {
    loadingDocument.value = false
  }
}

async function saveDocument() {
  if (!selectedPath.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    saveResult.value = await api.saveDocument(selectedPath.value, content.value)
    originalContent.value = content.value
  } catch (cause) {
    saveResult.value = null
    error.value = contentDashboardErrorMessage(cause)
  } finally {
    saving.value = false
  }
}

async function createDocument() {
  const path = createPath.value.trim()
  if (!path || creating.value) return
  creating.value = true
  error.value = ''
  try {
    const result = await api.createDocument(path, '')
    createOpen.value = false
    createPath.value = ''
    await refreshDocuments()
    await selectDocument(path)
    saveResult.value = result
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  } finally {
    creating.value = false
  }
}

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

async function logout() {
  await api.logout()
  clearNuxtData('content-dashboard-session')
  await navigateTo(`${adminPath}/login`)
}
</script>

<template>
  <div class="min-h-dvh bg-default text-default">
    <header class="flex flex-wrap items-center justify-between gap-3 border-b border-default px-4 py-3">
      <h1 class="text-lg font-semibold">Content dashboard</h1>
      <UButton
        v-if="session?.authenticated"
        color="neutral"
        variant="ghost"
        icon="i-lucide-log-out"
        label="Sign out"
        @click="logout"
      />
    </header>

    <main id="content-dashboard-main" class="mx-auto w-full max-w-7xl p-4">
      <div class="grid gap-4 md:grid-cols-[minmax(240px,300px)_1fr]">
        <AdminDocumentTree
          :documents="documents?.documents ?? []"
          :selected="selectedPath"
          @select="selectDocument"
        >
          <template #actions>
            <UButton
              size="xs"
              icon="i-lucide-plus"
              label="New"
              @click="createOpen = true"
            />
          </template>
        </AdminDocumentTree>

        <section aria-labelledby="editor-heading" class="min-w-0">
          <h2 id="editor-heading" class="sr-only">Document editor</h2>

          <p v-if="documentsStatus === 'pending'" class="text-sm text-muted">
            Loading documents…
          </p>

          <UCard v-if="selectedPath">
            <template #header>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <p class="font-mono text-xs break-all">{{ selectedPath }}</p>
                <div class="flex flex-wrap items-center gap-2">
                  <UBadge v-if="isDirty" color="warning" variant="subtle">
                    Unsaved changes
                  </UBadge>
                  <UButton
                    icon="i-lucide-save"
                    label="Save"
                    :loading="saving"
                    @click="saveDocument"
                  />
                  <UButton
                    icon="i-lucide-pencil"
                    label="Rename"
                    color="neutral"
                    variant="outline"
                    @click="openRename"
                  />
                  <UButton
                    icon="i-lucide-trash-2"
                    label="Delete"
                    color="error"
                    variant="outline"
                    @click="deleteOpen = true"
                  />
                </div>
              </div>
            </template>

            <div class="space-y-2">
              <label for="document-content" class="text-sm font-medium">
                Content
              </label>
              <UTextarea
                id="document-content"
                v-model="content"
                class="font-mono"
                :rows="24"
                :disabled="loadingDocument"
                aria-describedby="save-status"
                @keydown.ctrl.s.prevent="saveDocument"
                @keydown.meta.s.prevent="saveDocument"
              />
              <p class="text-xs text-muted">
                Ctrl/⌘ + S saves. The file is written first, then committed to
                Git.
              </p>
              <AdminSaveStatus
                id="save-status"
                :result="saveResult"
                :error="error"
              />
            </div>
          </UCard>

          <UCard v-else>
            <p class="text-sm text-muted">
              Select a document on the left, or create a new one.
            </p>
            <AdminSaveStatus
              v-if="saveResult || error"
              id="save-status"
              class="mt-2"
              :result="saveResult"
              :error="error"
            />
          </UCard>
        </section>
      </div>
    </main>

    <UModal
      v-model:open="createOpen"
      title="New document"
      description="Create a file in the content directory."
    >
      <template #body>
        <form
          id="create-document-form"
          class="space-y-2"
          @submit.prevent="createDocument"
        >
          <label for="create-document-path" class="text-sm font-medium">
            File path
          </label>
          <UInput
            id="create-document-path"
            v-model="createPath"
            placeholder="blog/new-post.md"
            autocomplete="off"
          />
          <p class="text-xs text-muted">
            Relative to the content directory. Allowed: .md, .mdx, .json, .yml,
            .yaml.
          </p>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            label="Cancel"
            color="neutral"
            variant="ghost"
            @click="createOpen = false"
          />
          <UButton
            label="Create"
            type="submit"
            form="create-document-form"
            :loading="creating"
            :disabled="!createPath.trim()"
          />
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="renameOpen"
      title="Rename document"
      :description="selectedPath ?? undefined"
    >
      <template #body>
        <form
          id="rename-document-form"
          class="space-y-2"
          @submit.prevent="renameDocument"
        >
          <label for="rename-document-path" class="text-sm font-medium">
            New path
          </label>
          <UInput
            id="rename-document-path"
            v-model="renameTo"
            autocomplete="off"
          />
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            label="Cancel"
            color="neutral"
            variant="ghost"
            @click="renameOpen = false"
          />
          <UButton
            label="Rename"
            type="submit"
            form="rename-document-form"
            :loading="renaming"
            :disabled="!renameTo.trim()"
          />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="deleteOpen" title="Delete document">
      <template #body>
        <p>
          Delete <code class="font-mono">{{ selectedPath }}</code>?
        </p>
        <p class="mt-2 text-sm text-muted">
          The file is removed and the deletion is committed to Git. It cannot be
          undone from the dashboard.
        </p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            label="Cancel"
            color="neutral"
            variant="ghost"
            @click="deleteOpen = false"
          />
          <UButton
            label="Delete"
            color="error"
            :loading="deleting"
            @click="deleteDocument"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
