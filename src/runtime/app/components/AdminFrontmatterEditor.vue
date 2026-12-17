<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { parseDate, type DateValue } from '@internationalized/date'
import { parseDocument } from 'yaml'
import { useRuntimeConfig } from '#imports'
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
  /** Compact single-column layout for the 1/3 inspector sidebar. */
  compact?: boolean
  /** Render blueprint layout groups as horizontal Kirby-style tabs. */
  tabsMode?: boolean
  /** Keys already rendered in the main canvas (e.g. `title` or hero `image`). */
  excludeKeys?: string[]
  /** Adds a "Media storage" tab for configuring Server / R2 / S3 storage. */
  showMediaStorage?: boolean
}

const props = defineProps<Props>()
const emit = defineEmits<{
  'update:content': [value: string]
  'pick-media': [set: (url: string, name: string) => void]
  'media-settings-saved': [defaultDestination: string]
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

const isJson = computed(() => /\.json$/i.test(props.path))
const source = computed(() => split(props.content))
const document = ref<YamlDocument | null>(null)
const jsonError = ref('')
/** The frontmatter (or JSON object) as plain values, refreshed after every change. */
const entries = ref<Record<string, unknown>>({})
/** Text being typed, before it is written to YAML/JSON. */
const drafts = ref<Record<string, string>>({})
const problems = ref<Record<string, string>>({})
/** Image URLs that failed to load, so their preview is not shown again. */
const brokenPreviews = ref<Record<string, boolean>>({})
const newKey = ref('')
const activeTab = ref('0')

function refreshEntries() {
  if (isJson.value) return
  const value = document.value?.toJS() as unknown
  entries.value =
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
}

watch(
  [() => props.path, () => props.version],
  () => {
    drafts.value = {}
    problems.value = {}
    brokenPreviews.value = {}
    jsonError.value = ''
    activeTab.value = '0'
    if (isJson.value) {
      document.value = null
      try {
        const parsed = JSON.parse(props.content || '{}') as unknown
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          entries.value = { ...(parsed as Record<string, unknown>) }
        } else {
          entries.value = {}
          jsonError.value = 'This JSON file does not contain an object at the root.'
        }
      } catch (cause) {
        entries.value = {}
        jsonError.value = (cause as Error).message
      }
      return
    }
    const data = source.value.data
    document.value = data === null ? null : parseDocument(data)
    refreshEntries()
  },
  { immediate: true },
)

const excluded = computed(() => new Set(props.excludeKeys ?? []))
const hasBlueprint = computed(() => Object.keys(props.fields ?? {}).length > 0)
const runtimeLayouts = computed<string[]>(() => {
  const raw = (useRuntimeConfig().public.contentDashboard as { layouts?: unknown })?.layouts
  return Array.isArray(raw)
    ? raw.filter((value): value is string => typeof value === 'string' && value.length > 0)
    : []
})

/** Blueprint fields grouped in tabs; every non-excluded field appears once. */
const tabs = computed(() => {
  const fields = props.fields ?? {}
  const layout = props.layout?.length
    ? props.layout
    : [{ label: 'Fields', fields: Object.keys(fields) }]
  const listed = new Set(layout.flatMap((tab) => tab.fields))
  const rest = Object.keys(fields).filter((key) => !listed.has(key))
  const all = rest.length
    ? [...layout, { label: 'More fields', fields: rest }]
    : layout
  return all
    .map((tab) => ({
      label: tab.label,
      fields: tab.fields.filter((key) => !excluded.value.has(key)),
    }))
    .filter((tab) => tab.fields.length > 0)
})

const tabItems = computed(() => {
  const items = tabs.value.map((tab, index) => ({
    label: tab.label,
    value: String(index),
  }))
  if (props.showMediaStorage) {
    items.push({ label: 'Media storage', value: 'media-storage' })
  }
  return items
})

const useTabs = computed(() => Boolean(props.tabsMode) && tabItems.value.length > 1)

const isMediaStorageTab = computed(() => useTabs.value && activeTab.value === 'media-storage')

const visibleTabs = computed(() => {
  if (isMediaStorageTab.value) return []
  if (!useTabs.value) return tabs.value
  const index = Math.min(Number(activeTab.value) || 0, Math.max(tabs.value.length - 1, 0))
  const active = tabs.value[index]
  return active ? [active] : []
})

/** Frontmatter/JSON keys the page type does not describe. */
const extraKeys = computed(() =>
  Object.keys(entries.value).filter((key) => !props.fields?.[key] && !excluded.value.has(key)),
)

function has(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(entries.value, key)
}

const THEME_COLOR_PRESETS = [
  { label: 'Primary', value: 'primary', css: 'var(--ui-primary)' },
  { label: 'Secondary', value: 'secondary', css: 'var(--ui-secondary)' },
  { label: 'Success', value: 'success', css: 'var(--ui-success)' },
  { label: 'Info', value: 'info', css: 'var(--ui-info)' },
  { label: 'Warning', value: 'warning', css: 'var(--ui-warning)' },
  { label: 'Error', value: 'error', css: 'var(--ui-error)' },
  { label: 'Neutral', value: 'neutral', css: 'var(--ui-text-muted)' },
] as const

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

const activeColorPickerKey = ref<string | null>(null)

function swatchColor(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return 'transparent'
  const preset = THEME_COLOR_PRESETS.find((item) => item.value === trimmed.toLowerCase())
  if (preset) return preset.css
  return HEX_COLOR_RE.test(trimmed) ? trimmed : 'transparent'
}

function pickerHex(key: string): string {
  const trimmed = draftOf(key).trim()
  return HEX_COLOR_RE.test(trimmed) ? trimmed : '#3b82f6'
}

function selectColorPreset(key: string, value: string) {
  activeColorPickerKey.value = null
  writeField(key, value)
}

function onColorPick(key: string, value: string | undefined) {
  if (value && activeColorPickerKey.value === key) {
    writeField(key, value)
  }
}

const ISO_DATE_RE = /^(\d{4}-\d{2}-\d{2})/

function calendarDateFor(key: string): DateValue | undefined {
  const raw = entries.value[key]
  const text =
    raw instanceof Date && !Number.isNaN(raw.getTime())
      ? raw.toISOString().slice(0, 10)
      : displayValue(key).trim()
  const match = ISO_DATE_RE.exec(text)
  if (!match) return undefined
  try {
    return parseDate(match[1]!)
  } catch {
    return undefined
  }
}

function onDateChange(key: string, value: unknown) {
  if (!value) {
    writeField(key, '')
    return
  }
  if (
    typeof value === 'object' &&
    'year' in value &&
    'month' in value &&
    'day' in value
  ) {
    const { year, month, day } = value as {
      year: number
      month: number
      day: number
    }
    const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    writeField(key, iso)
  }
}

function widgetFor(key: string): PageFieldType {
  const blueprint = props.fields?.[key]
  if (blueprint) return blueprint.type
  if (key === 'layout' && runtimeLayouts.value.length > 0) return 'select'
  const value = entries.value[key]
  if (typeof value === 'boolean') return 'toggle'
  if (typeof value === 'number') return 'number'
  if (Array.isArray(value)) {
    return value.every((item) => typeof item === 'string') ? 'tags' : 'json'
  }
  if (value !== null && typeof value === 'object') return 'json'
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return 'date'
    if (HEX_COLOR_RE.test(trimmed) || (/colou?r/i.test(key) && !/mode$/i.test(key))) {
      return 'color'
    }
  }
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
  if (widgetFor(key) === 'tags') {
    return key === 'tags' ? 'Add a tag' : `Add ${fieldLabel(key).toLowerCase()}…`
  }
  return ''
}

function isHalfWidth(key: string): boolean {
  if (props.compact) return false
  const explicit = props.fields?.[key]?.width
  if (explicit === 'half') return true
  if (explicit === 'full') return false
  const widget = widgetFor(key)
  return widget === 'date' || widget === 'toggle' || widget === 'select' || widget === 'number' || widget === 'color'
}

function fieldOptions(key: string): Array<{ label: string, value: string }> {
  const configured = props.fields?.[key]?.options
  if (configured) return configured
  if (key === 'layout' && runtimeLayouts.value.length > 0) {
    return runtimeLayouts.value.map((name) => ({ label: humanizeKey(name), value: name }))
  }
  return []
}

function fieldRequired(key: string): boolean {
  return props.fields?.[key]?.required ?? false
}

function displayValue(key: string): string {
  const value = entries.value[key]
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) {
    return value.every((item) => typeof item !== 'object' || item === null)
      ? value.map(String).join(', ')
      : JSON.stringify(value, null, 2)
  }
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
  if (isJson.value) {
    emit('update:content', `${JSON.stringify(entries.value, null, 2)}\n`)
    return
  }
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

/** Writes one value; empty values are removed in YAML or cleared in JSON. */
function writeField(key: string, value: unknown) {
  if (isJson.value) {
    const next = { ...entries.value }
    next[key] = value
    entries.value = next
    drafts.value = withoutKey(drafts.value, key)
    apply()
    return
  }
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
  if (isJson.value) {
    entries.value = withoutKey(entries.value, key)
    drafts.value = withoutKey(drafts.value, key)
    apply()
    return
  }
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
  if (isJson.value) {
    entries.value = { ...entries.value, [key]: defaultFor(key) }
    newKey.value = ''
    apply()
    return
  }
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
  <div :class="compact ? 'space-y-5 p-4' : 'mx-auto max-w-3xl space-y-6 p-6'">
    <p v-if="collection && !compact" class="flex items-center gap-1.5 text-xs text-dimmed">
      <UIcon name="i-lucide-database" class="size-3.5" aria-hidden="true" />
      <span>Collection <span class="font-mono text-default">{{ collection }}</span></span>
      <span v-if="Object.keys(schema ?? {}).length" class="tabular-nums">({{ Object.keys(schema ?? {}).length }} indexed fields)</span>
    </p>

    <UAlert
      v-if="jsonError"
      color="error"
      variant="soft"
      icon="i-lucide-triangle-alert"
      title="Could not parse JSON"
      :description="jsonError"
    />

    <div v-else-if="!isJson && !document && !hasBlueprint" class="flex flex-col items-start gap-2">
      <p class="text-sm text-muted">This document has no frontmatter.</p>
      <UButton icon="i-lucide-plus" label="Add frontmatter" size="sm" variant="outline" color="neutral" @click="initFrontmatter" />
    </div>

    <template v-else>
      <UTabs
        v-if="useTabs"
        v-model="activeTab"
        :items="tabItems"
        :content="false"
        variant="link"
        size="sm"
      />

      <AdminMediaSettings
        v-if="isMediaStorageTab"
        @saved="(saved) => emit('media-settings-saved', saved.defaultDestination)"
      />

      <template v-else>
      <section v-for="tab in visibleTabs" :key="tab.label" class="space-y-3">
        <p v-if="!useTabs" class="text-xs font-medium text-muted">{{ tab.label }}</p>
        <div :class="compact ? 'space-y-3.5' : 'grid gap-4 sm:grid-cols-2'">
          <UFormField
            v-for="key in tab.fields"
            :key="key"
            :label="fieldLabel(key)"
            :help="fieldHelp(key)"
            :required="fieldRequired(key)"
            :error="problems[key]"
            :class="isHalfWidth(key) ? '' : 'sm:col-span-2'"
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
              :placeholder="fieldPlaceholder(key)"
              class="w-full"
              @update:model-value="(value: unknown) => onTags(key, value)"
            />
            <div v-else-if="widgetFor(key) === 'media'" class="flex items-center gap-2">
              <img
                v-if="previewFor(key)"
                :src="previewFor(key)"
                alt=""
                class="size-8 shrink-0 rounded border border-default bg-elevated object-cover"
                @error="markBroken(key)"
              >
              <UFieldGroup class="w-full">
                <UInput
                  :model-value="draftOf(key)"
                  placeholder="/uploads/image.png"
                  class="w-full"
                  @update:model-value="(value: string | number) => setDraft(key, String(value))"
                  @change="commitField(key, 'text')"
                />
                <UButton icon="i-lucide-image" color="neutral" variant="outline" aria-label="Choose from the media library" @click="pickMedia(key)" />
              </UFieldGroup>
            </div>
            <UFieldGroup v-else-if="widgetFor(key) === 'color'" class="w-full">
              <UPopover :content="{ align: 'start', sideOffset: 6 }">
                <UButton
                  color="neutral"
                  variant="outline"
                  :aria-label="`Pick colour for ${fieldLabel(key)}`"
                  class="px-2"
                >
                  <span
                    class="block size-4 rounded border border-default"
                    :style="{ backgroundColor: swatchColor(draftOf(key)) }"
                  />
                </UButton>
                <template #content>
                  <div class="w-64 space-y-3 p-3">
                    <div class="space-y-1.5">
                      <p class="text-[11px] font-medium text-dimmed">Theme variables</p>
                      <div class="grid grid-cols-2 gap-1">
                        <UButton
                          v-for="preset in THEME_COLOR_PRESETS"
                          :key="preset.value"
                          size="xs"
                          :color="draftOf(key).trim().toLowerCase() === preset.value ? 'primary' : 'neutral'"
                          :variant="draftOf(key).trim().toLowerCase() === preset.value ? 'soft' : 'ghost'"
                          class="justify-start"
                          @click="selectColorPreset(key, preset.value)"
                        >
                          <span
                            class="size-3 shrink-0 rounded-full border border-default"
                            :style="{ backgroundColor: preset.css }"
                          />
                          <span>{{ preset.label }}</span>
                        </UButton>
                      </div>
                    </div>
                    <USeparator />
                    <div class="space-y-1.5">
                      <p class="text-[11px] font-medium text-dimmed">Custom colour</p>
                      <div @pointerdown="activeColorPickerKey = key">
                        <UColorPicker
                          :model-value="pickerHex(key)"
                          format="hex"
                          size="sm"
                          @update:model-value="(value: string | undefined) => onColorPick(key, value)"
                        />
                      </div>
                    </div>
                  </div>
                </template>
              </UPopover>
              <UInput
                :model-value="draftOf(key)"
                placeholder="#FFFFFF or primary"
                class="w-full font-mono"
                @update:model-value="(value: string | number) => setDraft(key, String(value))"
                @change="commitField(key, 'color')"
              />
            </UFieldGroup>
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
            <UInputDate
              v-else-if="widgetFor(key) === 'date'"
              :model-value="calendarDateFor(key)"
              class="w-full"
              @update:model-value="(value: unknown) => onDateChange(key, value)"
            >
              <template #trailing>
                <UPopover :content="{ align: 'end', sideOffset: 6 }">
                  <UButton
                    color="neutral"
                    variant="link"
                    size="sm"
                    icon="i-lucide-calendar"
                    :aria-label="`Pick date for ${fieldLabel(key)}`"
                    class="px-0"
                  />
                  <template #content>
                    <UCalendar
                      :model-value="calendarDateFor(key)"
                      class="p-2"
                      @update:model-value="(value: unknown) => onDateChange(key, value)"
                    />
                  </template>
                </UPopover>
              </template>
            </UInputDate>
            <UInput
              v-else
              :model-value="draftOf(key)"
              type="text"
              :placeholder="fieldPlaceholder(key)"
              class="w-full"
              @update:model-value="(value: string | number) => setDraft(key, String(value))"
              @change="commitField(key, widgetFor(key))"
            />
          </UFormField>
        </div>
      </section>

      <section v-if="extraKeys.length" class="space-y-3 border-t border-default pt-4">
        <p class="text-xs font-medium text-muted">{{ isJson ? 'Fields' : 'Other frontmatter' }}</p>
        <div :class="compact ? 'space-y-3.5' : 'grid gap-4 sm:grid-cols-2'">
          <UFormField
            v-for="key in extraKeys"
            :key="key"
            :label="fieldLabel(key)"
            :error="problems[key]"
            :class="isHalfWidth(key) ? '' : 'sm:col-span-2'"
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
                  :placeholder="fieldPlaceholder(key)"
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
                <UFieldGroup v-else-if="widgetFor(key) === 'color'" class="w-full">
                  <UPopover :content="{ align: 'start', sideOffset: 6 }">
                    <UButton
                      color="neutral"
                      variant="outline"
                      :aria-label="`Pick colour for ${fieldLabel(key)}`"
                      class="px-2"
                    >
                      <span
                        class="block size-4 rounded border border-default"
                        :style="{ backgroundColor: swatchColor(draftOf(key)) }"
                      />
                    </UButton>
                    <template #content>
                      <div class="w-64 space-y-3 p-3">
                        <div class="space-y-1.5">
                          <p class="text-[11px] font-medium text-dimmed">Theme variables</p>
                          <div class="grid grid-cols-2 gap-1">
                            <UButton
                              v-for="preset in THEME_COLOR_PRESETS"
                              :key="preset.value"
                              size="xs"
                              :color="draftOf(key).trim().toLowerCase() === preset.value ? 'primary' : 'neutral'"
                              :variant="draftOf(key).trim().toLowerCase() === preset.value ? 'soft' : 'ghost'"
                              class="justify-start"
                              @click="selectColorPreset(key, preset.value)"
                            >
                              <span
                                class="size-3 shrink-0 rounded-full border border-default"
                                :style="{ backgroundColor: preset.css }"
                              />
                              <span>{{ preset.label }}</span>
                            </UButton>
                          </div>
                        </div>
                        <USeparator />
                        <div class="space-y-1.5">
                          <p class="text-[11px] font-medium text-dimmed">Custom colour</p>
                          <div @pointerdown="activeColorPickerKey = key">
                            <UColorPicker
                              :model-value="pickerHex(key)"
                              format="hex"
                              size="sm"
                              @update:model-value="(value: string | undefined) => onColorPick(key, value)"
                            />
                          </div>
                        </div>
                      </div>
                    </template>
                  </UPopover>
                  <UInput
                    :model-value="draftOf(key)"
                    placeholder="#FFFFFF or primary"
                    class="w-full font-mono"
                    @update:model-value="(value: string | number) => setDraft(key, String(value))"
                    @change="commitField(key, 'color')"
                  />
                </UFieldGroup>
                <UInputDate
                  v-else-if="widgetFor(key) === 'date'"
                  :model-value="calendarDateFor(key)"
                  class="w-full"
                  @update:model-value="(value: unknown) => onDateChange(key, value)"
                >
                  <template #trailing>
                    <UPopover :content="{ align: 'end', sideOffset: 6 }">
                      <UButton
                        color="neutral"
                        variant="link"
                        size="sm"
                        icon="i-lucide-calendar"
                        :aria-label="`Pick date for ${fieldLabel(key)}`"
                        class="px-0"
                      />
                      <template #content>
                        <UCalendar
                          :model-value="calendarDateFor(key)"
                          class="p-2"
                          @update:model-value="(value: unknown) => onDateChange(key, value)"
                        />
                      </template>
                    </UPopover>
                  </template>
                </UInputDate>
                <UInput
                  v-else
                  :model-value="draftOf(key)"
                  class="w-full"
                  @update:model-value="(value: string | number) => setDraft(key, String(value))"
                  @change="commitField(key, 'text')"
                />
              </div>
              <UButton icon="i-lucide-x" color="neutral" variant="ghost" :aria-label="`Remove ${key}`" @click="removeField(key)" />
            </div>
          </UFormField>
        </div>
      </section>

      <div v-if="!compact" class="flex items-center gap-2 border-t border-default pt-4">
        <UInput v-model="newKey" placeholder="new field" size="sm" class="w-48" @keydown.enter="addField" />
        <UButton icon="i-lucide-plus" label="Add field" size="sm" color="neutral" variant="outline" :disabled="!newKey.trim()" @click="addField" />
      </div>
      <p v-if="!compact" class="text-xs text-muted">Changes update the file content immediately; save the document to commit them.</p>
      </template>
    </template>
  </div>
</template>
