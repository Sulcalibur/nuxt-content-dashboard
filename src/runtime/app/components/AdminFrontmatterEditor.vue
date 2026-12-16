<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { parseDocument } from 'yaml'
import {
  humanizeKey,
  type PageFieldType,
  type ResolvedPageField,
} from '../utils/page-types'
import { isImageUrl } from '../utils/assets'

interface Props {
  /** The whole document, frontmatter included. */
  content: string
  /** Reloads the form when the document changes. */
  path: string
  /** Bumped by the parent when the content was replaced (e.g. a restore). */
  version?: number
  /** Nuxt Content collection this document belongs to, when known. */
  collection?: string | null
  /** Field types indexed for that collection. */
  schema?: Record<string, string>
  /** Blueprint fields of the document's page type. */
  fields?: Record<string, ResolvedPageField>
  /** Tabs of the page type's form. */
  layout?: Array<{ label: string, fields: string[] }>
}

const props = defineProps<Props>()
const emit = defineEmits<{
  'update:content': [value: string]
  'pick-media': [set: (url: string, name: string) => void]
}>()

type YamlDocument = ReturnType<typeof parseDocument>

/** Splits `---` delimited YAML from the body, like the server does. */
function split(source: string): { data: string | null, body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source)
  if (!match) return { data: null, body: source }
  return { data: match[1] ?? '', body: source.slice(match[0].length) }
}

function join(data: string, body: string): string {
  const rest = body.startsWith('\n') ? body.slice(1) : body
  return data ? `---\n${data}\n---\n${rest}` : `---\n---\n${rest}`
}

const source = computed(() => split(props.content))
const document = ref<YamlDocument | null>(null)
/** The frontmatter as plain values, refreshed after every change. */
const entries = ref<Record<string, unknown>>({})
/** Text being typed, before it is written to the YAML. */
const drafts = ref<Record<string, string>>({})
const problems = ref<Record<string, string>>({})
/** Image URLs that failed to load, so their preview is not shown again. */
const brokenPreviews = ref<Record<string, boolean>>({})
const newKey = ref('')

function refreshEntries() {
  const value = document.value?.toJS() as unknown
  entries.value =
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
}

watch(
  [() => props.path, () => props.version],
  () => {
    const data = source.value.data
    document.value = data === null ? null : parseDocument(data)
    drafts.value = {}
    problems.value = {}
    brokenPreviews.value = {}
    refreshEntries()
  },
  { immediate: true },
)

const hasBlueprint = computed(() => Object.keys(props.fields ?? {}).length > 0)

/** Blueprint fields grouped in tabs; every field appears exactly once. */
const tabs = computed(() => {
  const fields = props.fields ?? {}
  const layout = props.layout?.length
    ? props.layout
    : [{ label: 'Fields', fields: Object.keys(fields) }]
  const listed = new Set(layout.flatMap((tab) => tab.fields))
  const rest = Object.keys(fields).filter((key) => !listed.has(key))
  return rest.length
    ? [...layout, { label: 'More fields', fields: rest }]
    : layout
})

/** Frontmatter keys the page type does not describe. */
const extraKeys = computed(() =>
  Object.keys(entries.value).filter((key) => !props.fields?.[key]),
)

function has(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(entries.value, key)
}

function widgetFor(key: string): PageFieldType {
  const blueprint = props.fields?.[key]
  if (blueprint) return blueprint.type
  const value = entries.value[key]
  if (typeof value === 'boolean') return 'toggle'
  if (typeof value === 'number') return 'number'
  if (Array.isArray(value)) {
    return value.every((item) => typeof item === 'string') ? 'tags' : 'json'
  }
  if (value !== null && typeof value === 'object') return 'json'
  switch (props.schema?.[key]) {
    case 'boolean':
      return 'toggle'
    case 'json':
      return 'json'
    case 'integer':
    case 'number':
    case 'float':
      return 'number'
    default:
      return 'text'
  }
}

function fieldLabel(key: string): string {
  return props.fields?.[key]?.label ?? humanizeKey(key)
}

function fieldHelp(key: string): string | undefined {
  return props.fields?.[key]?.help
}

function fieldPlaceholder(key: string): string {
  const blueprint = props.fields?.[key]
  if (blueprint?.placeholder) return blueprint.placeholder
  return widgetFor(key) === 'tags' ? 'one, two, three' : ''
}

function fieldOptions(key: string): Array<{ label: string, value: string }> {
  return props.fields?.[key]?.options ?? []
}

function fieldRequired(key: string): boolean {
  return props.fields?.[key]?.required ?? false
}

function displayValue(key: string): string {
  const value = entries.value[key]
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) return value.map(String).join(', ')
  if (typeof value === 'object') return JSON.stringify(value, null, 2)
  return String(value)
}

function draftOf(key: string): string {
  return drafts.value[key] ?? displayValue(key)
}

function setDraft(key: string, value: string) {
  drafts.value = { ...drafts.value, [key]: value }
  if (problems.value[key]) {
    problems.value = { ...problems.value, [key]: '' }
  }
}

function ensureDocument(): YamlDocument {
  if (!document.value) document.value = parseDocument('')
  return document.value
}

function apply() {
  const data = document.value?.toString({ lineWidth: 0 }).trimEnd() ?? ''
  emit('update:content', join(data, source.value.body))
}

function afterChange() {
  refreshEntries()
  apply()
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _removed, ...rest } = record
  return rest
}

/** Writes one value; empty values are removed instead of stored. */
function writeField(key: string, value: unknown) {
  const doc = ensureDocument()
  const empty =
    value === '' ||
    value === null ||
    value === undefined ||
    (Array.isArray(value) && !value.length)
  if (empty) doc.deleteIn([key])
  else doc.setIn([key], value)
  drafts.value = withoutKey(drafts.value, key)
  afterChange()
}

function removeField(key: string) {
  document.value?.deleteIn([key])
  drafts.value = withoutKey(drafts.value, key)
  afterChange()
}

function commitField(key: string, type: PageFieldType) {
  const raw = drafts.value[key]
  if (raw === undefined) return
  if (type === 'number') {
    if (raw.trim() === '' || Number.isNaN(Number(raw))) {
      writeField(key, '')
      return
    }
    writeField(key, Number(raw))
    return
  }
  if (type === 'tags') {
    writeField(
      key,
      raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    )
    return
  }
  if (type === 'json') {
    if (raw.trim() === '') {
      writeField(key, '')
      return
    }
    try {
      writeField(key, JSON.parse(raw))
    } catch {
      problems.value = { ...problems.value, [key]: 'Not valid JSON' }
    }
    return
  }
  writeField(key, raw)
}

function tagValues(key: string): string[] {
  const value = entries.value[key]
  return Array.isArray(value) ? value.map(String) : []
}

function onTags(key: string, value: unknown) {
  writeField(key, Array.isArray(value) ? value.map(String) : [])
}

function pickMedia(key: string) {
  emit('pick-media', (url: string) => writeField(key, url))
}

/** The image shown beside a media field, when its URL names a picture that loads. */
function previewFor(key: string): string {
  const value = draftOf(key).trim()
  if (!value || brokenPreviews.value[key] || !isImageUrl(value)) return ''
  return value
}

function markBroken(key: string) {
  brokenPreviews.value = { ...brokenPreviews.value, [key]: true }
}

function defaultFor(key: string): unknown {
  switch (widgetFor(key)) {
    case 'toggle':
      return false
    case 'number':
      return 0
    case 'tags':
      return []
    case 'json':
      return {}
    default:
      return ''
  }
}

function addField() {
  const key = newKey.value.trim()
  if (!key || props.fields?.[key] || has(key)) return
  ensureDocument().setIn([key], defaultFor(key))
  newKey.value = ''
  afterChange()
}

function initFrontmatter() {
  document.value = parseDocument('')
  if (!hasBlueprint.value) document.value.setIn(['title'], '')
  refreshEntries()
  apply()
}
</script>

<template>
  <div class="space-y-5 p-5">
    <p v-if="collection" class="flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-dimmed uppercase">
      <UIcon name="i-lucide-database" class="size-3" aria-hidden="true" />
      Collection: {{ collection }}
      <span v-if="Object.keys(schema ?? {}).length">· {{ Object.keys(schema ?? {}).length }} indexed fields</span>
    </p>

    <div v-if="!document && !hasBlueprint" class="flex flex-col items-start gap-2">
      <p class="text-sm text-muted">This document has no frontmatter.</p>
      <UButton icon="i-lucide-plus" label="Add frontmatter" size="sm" variant="outline" color="neutral" @click="initFrontmatter" />
    </div>

    <template v-else>
      <section v-for="tab in tabs" :key="tab.label" class="space-y-3">
        <p class="font-mono text-[10px] tracking-wider text-dimmed uppercase">{{ tab.label }}</p>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField
            v-for="key in tab.fields"
            :key="key"
            :label="fieldLabel(key)"
            :help="fieldHelp(key)"
            :required="fieldRequired(key)"
            :error="problems[key]"
            :class="widgetFor(key) === 'text' || widgetFor(key) === 'date' || widgetFor(key) === 'toggle' || widgetFor(key) === 'select' ? '' : 'sm:col-span-2'"
          >
            <USwitch
              v-if="widgetFor(key) === 'toggle'"
              :model-value="Boolean(entries[key])"
              @update:model-value="(value: boolean) => writeField(key, value)"
            />
            <USelect
              v-else-if="widgetFor(key) === 'select'"
              :model-value="String(entries[key] ?? '')"
              :items="fieldOptions(key)"
              placeholder="Choose…"
              class="w-full"
              @update:model-value="(value: string) => writeField(key, value)"
            />
            <UInputTags
              v-else-if="widgetFor(key) === 'tags'"
              :model-value="tagValues(key)"
              placeholder="Add a tag"
              class="w-full"
              @update:model-value="(value: unknown) => onTags(key, value)"
            />
            <div v-else-if="widgetFor(key) === 'media'" class="flex items-center gap-2">
              <img
                v-if="previewFor(key)"
                :src="previewFor(key)"
                alt=""
                class="size-9 shrink-0 rounded border border-default bg-elevated object-cover"
                @error="markBroken(key)"
              >
              <UInput
                :model-value="draftOf(key)"
                placeholder="/uploads/image.png"
                class="w-full"
                @update:model-value="(value: string | number) => setDraft(key, String(value))"
                @change="commitField(key, 'text')"
              />
              <UButton icon="i-lucide-image" color="neutral" variant="outline" aria-label="Choose from the media library" @click="pickMedia(key)" />
            </div>
            <UTextarea
              v-else-if="widgetFor(key) === 'textarea' || widgetFor(key) === 'json'"
              :model-value="draftOf(key)"
              :rows="widgetFor(key) === 'json' ? 3 : 4"
              :class="widgetFor(key) === 'json' ? 'w-full font-mono text-xs' : 'w-full'"
              @update:model-value="(value: string) => setDraft(key, value)"
              @change="commitField(key, widgetFor(key))"
            />
            <UInput
              v-else-if="widgetFor(key) === 'number'"
              :model-value="draftOf(key)"
              type="number"
              class="w-full"
              @update:model-value="(value: string | number) => setDraft(key, String(value))"
              @change="commitField(key, 'number')"
            />
            <UInput
              v-else
              :model-value="draftOf(key)"
              :type="widgetFor(key) === 'date' ? 'date' : 'text'"
              :placeholder="fieldPlaceholder(key)"
              class="w-full"
              @update:model-value="(value: string | number) => setDraft(key, String(value))"
              @change="commitField(key, widgetFor(key))"
            />
          </UFormField>
        </div>
      </section>

      <section v-if="extraKeys.length" class="space-y-3 border-t border-default pt-4">
        <p class="font-mono text-[10px] tracking-wider text-dimmed uppercase">Other frontmatter</p>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField
            v-for="key in extraKeys"
            :key="key"
            :label="fieldLabel(key)"
            :error="problems[key]"
            :class="widgetFor(key) === 'text' || widgetFor(key) === 'date' || widgetFor(key) === 'toggle' ? '' : 'sm:col-span-2'"
          >
            <div class="flex items-start gap-2">
              <div class="min-w-0 flex-1">
                <USwitch
                  v-if="widgetFor(key) === 'toggle'"
                  :model-value="Boolean(entries[key])"
                  @update:model-value="(value: boolean) => writeField(key, value)"
                />
                <UInputTags
                  v-else-if="widgetFor(key) === 'tags'"
                  :model-value="tagValues(key)"
                  class="w-full"
                  @update:model-value="(value: unknown) => onTags(key, value)"
                />
                <UTextarea
                  v-else-if="widgetFor(key) === 'json'"
                  :model-value="draftOf(key)"
                  :rows="3"
                  class="w-full font-mono text-xs"
                  @update:model-value="(value: string) => setDraft(key, value)"
                  @change="commitField(key, 'json')"
                />
                <UInput
                  v-else-if="widgetFor(key) === 'number'"
                  :model-value="draftOf(key)"
                  type="number"
                  class="w-full"
                  @update:model-value="(value: string | number) => setDraft(key, String(value))"
                  @change="commitField(key, 'number')"
                />
                <UInput
                  v-else
                  :model-value="draftOf(key)"
                  class="w-full"
                  @update:model-value="(value: string | number) => setDraft(key, String(value))"
                  @change="commitField(key, 'text')"
                />
              </div>
              <UButton icon="i-lucide-x" color="neutral" variant="ghost" size="sm" :aria-label="`Remove ${key}`" @click="removeField(key)" />
            </div>
          </UFormField>
        </div>
      </section>

      <div class="flex items-center gap-2 border-t border-default pt-4">
        <UInput v-model="newKey" placeholder="new field" size="sm" class="w-48" @keydown.enter="addField" />
        <UButton icon="i-lucide-plus" label="Add field" size="sm" color="neutral" variant="outline" :disabled="!newKey.trim()" @click="addField" />
      </div>
      <p class="text-xs text-muted">Changes update the file content immediately; save the document to commit them.</p>
    </template>
  </div>
</template>
