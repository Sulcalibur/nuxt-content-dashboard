<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue'
import {
  PAGE_FIELD_TYPES,
  humanizeKey,
  serializePageTypeConfig,
  type EditorLayout,
  type PageFieldType,
  type PageFieldWidth,
  type ResolvedPageField,
  type ResolvedPageType,
} from '../utils/page-types'

import type { PaletteComponent } from '../utils/palette'

/**
 * Interactive Layout Studio slideover: lets editors switch the Kirby-style
 * layout preset (`editorial`, `media`, `form`, `split`) and customize fields,
 * widgets, widths, sections, and available Nuxt components live.
 */
const props = defineProps<{
  pageType: ResolvedPageType
  layout: EditorLayout
  /** True when the current type has browser-saved overrides. */
  customized: boolean
  /** Extra keys present in the open document but not yet in the blueprint. */
  discoveredKeys: string[]
  /** All Nuxt content components discovered/configured in this app. */
  availableComponents: PaletteComponent[]
}>()

const emit = defineEmits<{
  'update:layout': [value: EditorLayout]
  'update:pageType': [value: ResolvedPageType]
  reset: []
}>()

const open = defineModel<boolean>('open', { required: true })

const presets: Array<{ id: EditorLayout, label: string, subtitle: string }> = [
  { id: 'editorial', label: 'Editorial', subtitle: '2/3 writing + 1/3 sidebar' },
  { id: 'media', label: 'Media', subtitle: 'Hero image + details' },
  { id: 'form', label: 'Form', subtitle: 'Tabbed fields & JSON' },
  { id: 'split', label: 'Split', subtitle: 'Raw source + preview' },
]

const fieldTypeItems = PAGE_FIELD_TYPES.map((type) => ({
  label: type,
  value: type,
}))

const newFieldKey = ref('')
const newSectionLabel = ref('')
const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
onScopeDispose(() => clearTimeout(copiedTimer))

const sections = computed(() =>
  props.pageType.layout.length
    ? props.pageType.layout
    : [{ label: 'Fields', fields: Object.keys(props.pageType.fields) }],
)

function cloneType(): ResolvedPageType {
  return {
    ...props.pageType,
    fields: Object.fromEntries(
      Object.entries(props.pageType.fields).map(([key, field]) => [key, { ...field }]),
    ),
    layout: sections.value.map((section) => ({
      label: section.label,
      fields: [...section.fields],
    })),
  }
}

function updateField(key: string, patch: Partial<ResolvedPageField>) {
  const next = cloneType()
  const existing = next.fields[key]
  if (!existing) return
  next.fields[key] = { ...existing, ...patch }
  emit('update:pageType', next)
}

function toggleWidth(key: string) {
  const current = props.pageType.fields[key]?.width
  const nextWidth: PageFieldWidth = current === 'half' ? 'full' : 'half'
  updateField(key, { width: nextWidth })
}

function moveField(sectionIndex: number, fieldIndex: number, direction: -1 | 1) {
  const next = cloneType()
  const section = next.layout[sectionIndex]
  if (!section) return
  const target = fieldIndex + direction
  if (target < 0 || target >= section.fields.length) return
  const [moved] = section.fields.splice(fieldIndex, 1)
  if (!moved) return
  section.fields.splice(target, 0, moved)
  emit('update:pageType', next)
}

function removeField(sectionIndex: number, key: string) {
  const next = cloneType()
  const section = next.layout[sectionIndex]
  if (section) {
    section.fields = section.fields.filter((item) => item !== key)
  }
  const { [key]: _removed, ...remaining } = next.fields
  next.fields = remaining
  next.layout = next.layout.filter((tab) => tab.fields.length > 0)
  emit('update:pageType', next)
}

function addField(rawKey?: string) {
  const key = (rawKey ?? newFieldKey.value).trim()
  if (!key || props.pageType.fields[key]) return
  const next = cloneType()
  next.fields[key] = {
    key,
    type: 'text',
    label: humanizeKey(key),
    required: false,
  }
  if (!next.layout.length) {
    next.layout.push({ label: 'Fields', fields: [key] })
  } else {
    next.layout[0]!.fields.push(key)
  }
  newFieldKey.value = ''
  emit('update:pageType', next)
}

function renameSection(sectionIndex: number, label: string) {
  const next = cloneType()
  const section = next.layout[sectionIndex]
  if (!section) return
  section.label = label
  emit('update:pageType', next)
}

function addSection() {
  const label = newSectionLabel.value.trim()
  if (!label) return
  const next = cloneType()
  next.layout.push({ label, fields: [] })
  newSectionLabel.value = ''
  emit('update:pageType', next)
}

function moveFieldToSection(fromSection: number, key: string, toSection: number) {
  if (fromSection === toSection) return
  const next = cloneType()
  const source = next.layout[fromSection]
  const target = next.layout[toSection]
  if (!source || !target) return
  source.fields = source.fields.filter((item) => item !== key)
  target.fields.push(key)
  emit('update:pageType', next)
}

function isComponentEnabled(name: string): boolean {
  if (!props.pageType.components) return true
  return props.pageType.components.includes(name)
}

function toggleComponent(name: string) {
  const next = cloneType()
  const allNames = props.availableComponents.map((entry) => entry.name)
  const current = new Set(next.components ?? allNames)
  if (current.has(name)) current.delete(name)
  else current.add(name)
  const list = allNames.filter((item) => current.has(item))
  // If every component is enabled again, omit `components` so it stays "all".
  if (list.length === allNames.length) {
    const { components: _removed, ...rest } = next
    emit('update:pageType', rest)
    return
  }
  emit('update:pageType', { ...next, components: list })
}

async function copyBlueprint() {
  try {
    await navigator.clipboard.writeText(serializePageTypeConfig({
      ...props.pageType,
      editorLayout: props.layout,
    }))
    copied.value = true
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => {
      copied.value = false
    }, 2000)
  } catch {
    copied.value = false
  }
}
</script>

<template>
  <USlideover
    v-model:open="open"
    :title="`${pageType.label} layout`"
    description="Customize how this content type looks in the dashboard without changing your Markdown or JSON files."
    :ui="{ content: 'max-w-md' }"
  >
    <template #body>
      <div class="space-y-6">
        <!-- 1. Visual layout preset picker -->
        <section class="space-y-2.5">
          <h3 class="font-mono text-[10px] tracking-wider text-dimmed uppercase">
            Layout style
          </h3>
          <div class="grid grid-cols-2 gap-2.5">
            <button
              v-for="preset in presets"
              :key="preset.id"
              type="button"
              class="flex flex-col gap-2 rounded-lg border p-2.5 text-left transition-colors"
              :class="layout === preset.id
                ? 'border-primary bg-primary/5 text-highlighted'
                : 'border-default bg-default text-default hover:bg-elevated/60'"
              :aria-pressed="layout === preset.id"
              @click="emit('update:layout', preset.id)"
            >
              <!-- Mini wireframe thumbnail -->
              <div class="flex h-12 w-full gap-1 rounded border border-default bg-elevated/40 p-1">
                <template v-if="preset.id === 'editorial'">
                  <div class="flex flex-[2] flex-col gap-1 rounded-xs bg-default p-1">
                    <span class="h-1.5 w-2/3 rounded-xs bg-primary/40" />
                    <span class="h-1 w-full rounded-xs bg-elevated" />
                    <span class="h-1 w-4/5 rounded-xs bg-elevated" />
                  </div>
                  <div class="flex flex-1 flex-col gap-1 rounded-xs bg-elevated/70 p-1">
                    <span class="h-1.5 w-full rounded-xs bg-default" />
                    <span class="h-1.5 w-full rounded-xs bg-default" />
                    <span class="h-1.5 w-2/3 rounded-xs bg-default" />
                  </div>
                </template>
                <template v-else-if="preset.id === 'media'">
                  <div class="flex flex-[3] flex-col gap-1 rounded-xs bg-default p-1">
                    <span class="flex-1 rounded-xs bg-primary/25" />
                    <span class="h-1 w-1/2 rounded-xs bg-elevated" />
                  </div>
                  <div class="flex flex-[2] flex-col gap-1 rounded-xs bg-elevated/70 p-1">
                    <span class="h-1.5 w-full rounded-xs bg-default" />
                    <span class="h-1.5 w-full rounded-xs bg-default" />
                  </div>
                </template>
                <template v-else-if="preset.id === 'form'">
                  <div class="mx-auto flex w-4/5 flex-col gap-1 rounded-xs bg-default p-1">
                    <div class="flex gap-1">
                      <span class="h-1 w-4 rounded-xs bg-primary/50" />
                      <span class="h-1 w-4 rounded-xs bg-elevated" />
                    </div>
                    <span class="h-1.5 w-full rounded-xs bg-elevated" />
                    <div class="grid grid-cols-2 gap-1">
                      <span class="h-1.5 rounded-xs bg-elevated" />
                      <span class="h-1.5 rounded-xs bg-elevated" />
                    </div>
                  </div>
                </template>
                <template v-else>
                  <div class="flex flex-1 flex-col gap-1 rounded-xs bg-default p-1">
                    <span class="h-1 w-3/4 rounded-xs bg-elevated" />
                    <span class="h-1 w-full rounded-xs bg-elevated" />
                    <span class="h-1 w-2/3 rounded-xs bg-elevated" />
                  </div>
                  <div class="flex flex-1 flex-col gap-1 rounded-xs bg-default p-1">
                    <span class="h-1.5 w-2/3 rounded-xs bg-primary/35" />
                    <span class="h-1 w-full rounded-xs bg-elevated" />
                  </div>
                </template>
              </div>
              <div>
                <p class="text-xs font-medium text-highlighted">{{ preset.label }}</p>
                <p class="text-[11px] text-muted">{{ preset.subtitle }}</p>
              </div>
            </button>
          </div>
        </section>

        <USeparator />

        <!-- 2. Blueprint sections & fields -->
        <section class="space-y-4">
          <div class="flex items-center justify-between gap-2">
            <h3 class="font-mono text-[10px] tracking-wider text-dimmed uppercase">
              Sections &amp; fields
            </h3>
            <span class="font-mono text-[10px] text-dimmed">
              {{ Object.keys(pageType.fields).length }} fields
            </span>
          </div>

          <div
            v-for="(section, sectionIndex) in sections"
            :key="`${sectionIndex}-${section.label}`"
            class="space-y-2 rounded-lg border border-default bg-elevated/25 p-3"
          >
            <UInput
              :model-value="section.label"
              size="xs"
              variant="none"
              class="w-full"
              :ui="{ base: 'px-1 font-mono text-[11px] tracking-wider text-muted uppercase' }"
              aria-label="Section name"
              @update:model-value="(value: string | number) => renameSection(sectionIndex, String(value))"
            />

            <p v-if="!section.fields.length" class="px-1 py-1 text-xs text-dimmed">
              No fields in this section yet.
            </p>

            <ul v-else class="space-y-1.5">
              <li
                v-for="(key, fieldIndex) in section.fields"
                :key="key"
                class="flex items-center gap-1.5 rounded-md border border-default bg-default px-2 py-1.5"
              >
                <div class="flex flex-col">
                  <button
                    type="button"
                    class="text-dimmed hover:text-default disabled:opacity-30"
                    :disabled="fieldIndex === 0"
                    :aria-label="`Move ${key} up`"
                    @click="moveField(sectionIndex, fieldIndex, -1)"
                  >
                    <UIcon name="i-lucide-chevron-up" class="size-3" />
                  </button>
                  <button
                    type="button"
                    class="text-dimmed hover:text-default disabled:opacity-30"
                    :disabled="fieldIndex === section.fields.length - 1"
                    :aria-label="`Move ${key} down`"
                    @click="moveField(sectionIndex, fieldIndex, 1)"
                  >
                    <UIcon name="i-lucide-chevron-down" class="size-3" />
                  </button>
                </div>

                <div class="min-w-0 flex-1">
                  <p class="truncate text-xs font-medium text-highlighted">
                    {{ pageType.fields[key]?.label ?? humanizeKey(key) }}
                  </p>
                  <p class="truncate font-mono text-[10px] text-dimmed">{{ key }}</p>
                </div>

                <USelect
                  :model-value="pageType.fields[key]?.type ?? 'text'"
                  :items="fieldTypeItems"
                  size="xs"
                  class="w-24 shrink-0"
                  :aria-label="`Widget for ${key}`"
                  @update:model-value="(value: string) => updateField(key, { type: value as PageFieldType })"
                />

                <UTooltip :text="pageType.fields[key]?.width === 'half' ? 'Half width (click for full)' : 'Full width (click for half)'">
                  <UButton
                    :icon="pageType.fields[key]?.width === 'half' ? 'i-lucide-columns-2' : 'i-lucide-square'"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    :aria-label="`Toggle width for ${key}`"
                    @click="toggleWidth(key)"
                  />
                </UTooltip>

                <UDropdownMenu
                  v-if="sections.length > 1"
                  :items="[sections.map((target, targetIndex) => ({
                    label: `Move to ${target.label}`,
                    disabled: targetIndex === sectionIndex,
                    onSelect: () => moveFieldToSection(sectionIndex, key, targetIndex),
                  }))]"
                >
                  <UButton
                    icon="i-lucide-folder-input"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    :aria-label="`Move ${key} to another section`"
                  />
                </UDropdownMenu>

                <UButton
                  icon="i-lucide-x"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  :aria-label="`Remove ${key}`"
                  @click="removeField(sectionIndex, key)"
                />
              </li>
            </ul>
          </div>

          <!-- Quick-add discovered fields from the open file -->
          <div v-if="discoveredKeys.length" class="space-y-1.5">
            <p class="text-[11px] text-muted">Fields in this file not in the blueprint yet:</p>
            <div class="flex flex-wrap gap-1.5">
              <UButton
                v-for="key in discoveredKeys"
                :key="key"
                icon="i-lucide-plus"
                :label="key"
                size="xs"
                color="neutral"
                variant="outline"
                @click="addField(key)"
              />
            </div>
          </div>

          <!-- Add custom field or section -->
          <div class="space-y-2 pt-1">
            <UFieldGroup class="w-full">
              <UInput
                v-model="newFieldKey"
                placeholder="Add field key (e.g. subtitle)"
                size="sm"
                class="w-full"
                autocomplete="off"
                @keydown.enter.prevent="addField()"
              />
              <UButton
                icon="i-lucide-plus"
                label="Field"
                size="sm"
                color="neutral"
                variant="outline"
                :disabled="!newFieldKey.trim()"
                @click="addField()"
              />
            </UFieldGroup>

            <UFieldGroup class="w-full">
              <UInput
                v-model="newSectionLabel"
                placeholder="Add section / tab (e.g. SEO)"
                size="sm"
                class="w-full"
                autocomplete="off"
                @keydown.enter.prevent="addSection"
              />
              <UButton
                icon="i-lucide-plus"
                label="Section"
                size="sm"
                color="neutral"
                variant="outline"
                :disabled="!newSectionLabel.trim()"
                @click="addSection"
              />
            </UFieldGroup>
          </div>
        </section>

        <!-- 3. Available Nuxt components for this page type -->
        <template v-if="availableComponents.length">
          <USeparator />
          <section class="space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <h3 class="font-mono text-[10px] tracking-wider text-dimmed uppercase">
                Available components
              </h3>
              <span class="font-mono text-[10px] text-dimmed">
                {{ pageType.components ? `${pageType.components.length} of ${availableComponents.length}` : 'All' }}
              </span>
            </div>
            <p class="text-[11px] text-muted">
              Choose which Nuxt components appear in the Blocks gallery and <span class="rounded bg-elevated px-1 py-0.5 font-mono text-[10px]">//</span> quick-add for {{ pageType.label }} pages.
            </p>
            <div class="flex flex-wrap gap-1.5">
              <UButton
                v-for="entry in availableComponents"
                :key="entry.name"
                :icon="isComponentEnabled(entry.name) ? 'i-lucide-check' : 'i-lucide-plus'"
                :label="entry.label"
                size="xs"
                :color="isComponentEnabled(entry.name) ? 'primary' : 'neutral'"
                :variant="isComponentEnabled(entry.name) ? 'soft' : 'outline'"
                :aria-pressed="isComponentEnabled(entry.name)"
                @click="toggleComponent(entry.name)"
              />
            </div>
          </section>
        </template>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full items-center justify-between gap-2">
        <UButton
          v-if="customized"
          label="Reset"
          icon="i-lucide-rotate-ccw"
          size="sm"
          color="neutral"
          variant="ghost"
          @click="emit('reset')"
        />
        <span v-else class="text-xs text-dimmed">Saved in browser</span>

        <div class="flex items-center gap-2">
          <UButton
            :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
            :label="copied ? 'Copied config' : 'Copy blueprint'"
            size="sm"
            :color="copied ? 'success' : 'neutral'"
            variant="outline"
            @click="copyBlueprint"
          />
          <UButton label="Done" size="sm" @click="open = false" />
        </div>
      </div>
    </template>
  </USlideover>
</template>
