import { stringify } from 'yaml'

/**
 * Page types are the dashboard's blueprints: they say which documents share an
 * editing form, how that form is laid out, and what a new document of that
 * type starts as. They are resolved once at module setup, so the browser gets
 * plain JSON and no matching logic has to run twice.
 */

export const PAGE_FIELD_TYPES = [
  'text',
  'textarea',
  'number',
  'toggle',
  'select',
  'tags',
  'date',
  'media',
  'color',
  'json',
] as const

export type PageFieldType = (typeof PAGE_FIELD_TYPES)[number]

/**
 * Kirby-inspired editor layouts that shape the dashboard surface for a page
 * type while keeping the underlying Markdown/JSON file completely standard.
 */
export const EDITOR_LAYOUTS = ['editorial', 'media', 'form', 'split'] as const

export type EditorLayout = (typeof EDITOR_LAYOUTS)[number]

export const PAGE_FIELD_WIDTHS = ['full', 'half'] as const

export type PageFieldWidth = (typeof PAGE_FIELD_WIDTHS)[number]

export const PAGE_SIDEBAR_PLACEMENTS = ['overview', 'tree'] as const

export type PageSidebarPlacement = (typeof PAGE_SIDEBAR_PLACEMENTS)[number]

export const PAGE_TYPE_ID = /^\w[\w-]{0,39}$/

/** Values available in `{…}` placeholders of create templates. */
export interface TemplateValues {
  title: string
  slug: string
  today: string
  type: string
}

export interface PageFieldOptions {
  /** Defaults to a humanised key, e.g. `cover_image` → "Cover image". */
  label?: string
  /** @default 'text' */
  type?: PageFieldType
  help?: string
  placeholder?: string
  required?: boolean
  /** Choices for `select`. A list uses each entry as label and value. */
  options?: string[] | Record<string, string>
  /** Media destination for `media` fields. Defaults to the first destination. */
  destination?: string
  /** Column span in multi-column forms (`half` or `full`). */
  width?: PageFieldWidth
}

export type PageTypeFrontmatterValue =
  | string
  | number
  | boolean
  | Array<string | number | boolean>

export interface PageTypeCreateOptions {
  /**
   * File path template relative to `contentDir`. Variables: `{title}`,
   * `{slug}`, `{today}` and `{type}`.
   */
  path: string
  /**
   * Frontmatter values for Markdown documents: strings (which may use the
   * same variables), numbers, booleans, or lists of those. Nested values
   * belong in `content`.
   */
  frontmatter?: Record<string, PageTypeFrontmatterValue>
  /** Markdown body template, appended after the frontmatter. */
  body?: string
  /**
   * Full file template for non-Markdown documents (JSON, YAML…). When set,
   * `frontmatter` and `body` are ignored.
   */
  content?: string
}

export interface PageTypeLayoutTab {
  label: string
  fields: string[]
}

export interface PageTypeOptions {
  /** Defaults to a humanised id. */
  label?: string
  /** @default 'i-lucide-file-text' */
  icon?: string
  /**
   * Globs relative to `contentDir` that select this type, e.g.
   * `blog/**\/*.md`. The first matching type wins. When omitted, a type with a
   * `create` path matches the documents that path creates.
   */
  match?: string[]
  /**
   * Frontmatter key the draft/published toggle reads.
   * @default 'draft'; `false` hides the toggle for this type.
   */
  draftField?: string | false
  create?: PageTypeCreateOptions
  /** Form fields; they decide the widget, label and layout of each key. */
  fields?: Record<string, PageFieldOptions>
  /**
   * Where matching documents appear in the dashboard sidebar:
   * - `overview`: promoted to the top-level Overview section (e.g. Site settings)
   * - `tree` (default): grouped under their folder in the document tree
   */
  sidebar?: PageSidebarPlacement
  /**
   * Default editor layout for documents of this type:
   * - `editorial`: 2/3 distraction-free writing canvas + 1/3 metadata sidebar
   * - `media`: visual hero preview + metadata fields
   * - `form`: structured tabbed form (ideal for JSON and data-heavy pages)
   * - `split`: raw Markdown + live preview side by side
   */
  editorLayout?: EditorLayout
  /**
   * Allowed component names for this page type's gallery and quick-add palette
   * (e.g. `['content-callout', 'content-quote']`). When omitted, all discovered
   * and configured components are available.
   */
  components?: string[]
  /**
   * Tabs of the editing form, in order. Fields not listed are put in a final
   * "More fields" tab. Without a layout every field is one tab.
   */
  layout?: PageTypeLayoutTab[]
}

/**
 * A resolved type goes through Nuxt's runtime config to reach the browser, and
 * that rewrites every `null` and `undefined` property to `""` (see `compact`).
 * So optional data is left out, never set to an empty value: a type without a
 * `create` template has no `create` property.
 */
export interface ResolvedPageField {
  key: string
  type: PageFieldType
  label: string
  help?: string
  placeholder?: string
  required: boolean
  /** Choices of a `select` field. */
  options?: Array<{ label: string, value: string }>
  /** Destination of a `media` field; the default destination when left out. */
  destination?: string
  /** Column span in multi-column forms; omitted when automatic. */
  width?: PageFieldWidth
}

export interface ResolvedPageCreate {
  path: string
  frontmatter: Record<string, PageTypeFrontmatterValue>
  body: string
  /** Replaces `frontmatter` and `body` when set. */
  content?: string
}

export interface ResolvedPageType {
  id: string
  label: string
  icon: string
  match: string[]
  /** Frontmatter key of the draft/published toggle; left out when the type has none. */
  draftField?: string
  /** Left out when documents of this type cannot be created from a template. */
  create?: ResolvedPageCreate
  /** Where matching documents appear in the sidebar; defaults to `tree`. */
  sidebar?: PageSidebarPlacement
  /** Default editor layout; inferred from the file/type when omitted. */
  editorLayout?: EditorLayout
  /** Allowed component names for this type; omitted means all components. */
  components?: string[]
  fields: Record<string, ResolvedPageField>
  layout: PageTypeLayoutTab[]
}

const TEMPLATE_VARIABLE = /\{(title|slug|today|type)\}/g

/** `cover_image` → "Cover image", for field labels. */
export function humanizeKey(key: string): string {
  const words = key.replace(/[_-]+/g, ' ').trim()
  if (!words) return key
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** A URL-safe slug for a document title. */
export function slugifyTitle(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Content paths always use forward slashes and no leading `./` or `/`. */
export function normalizeDocumentPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.?\//, '')
}

/**
 * Compiles a small glob into a regular expression: `*` and `?` stay inside one
 * path segment, `**` crosses segments and `**\/` also matches no directory.
 */
export function globToRegExp(glob: string): RegExp {
  const pattern = normalizeDocumentPath(glob)
  let source = ''
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index] ?? ''
    if (char === '*') {
      if (pattern[index + 1] === '*') {
        index++
        if (pattern[index + 1] === '/') {
          index++
          source += '(?:.*/)?'
        } else {
          source += '.*'
        }
      } else {
        source += '[^/]*'
      }
    } else if (char === '?') {
      source += '[^/]'
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    }
  }
  return new RegExp(`^${source}$`)
}

export function matchesPageType(type: ResolvedPageType, path: string): boolean {
  const normalized = normalizeDocumentPath(path)
  return type.match.some((glob) => globToRegExp(glob).test(normalized))
}

/** The first type whose globs match the path, in configuration order. */
export function matchPageType(
  path: string,
  types: ResolvedPageType[] | undefined,
): ResolvedPageType | null {
  if (!path || !types?.length) return null
  return types.find((type) => matchesPageType(type, path)) ?? null
}

export function fillTemplate(template: string, values: TemplateValues): string {
  return template.replace(
    TEMPLATE_VARIABLE,
    (placeholder, name: string) => values[name as keyof TemplateValues] ?? placeholder,
  )
}

function resolveFieldOptions(
  options: PageFieldOptions['options'],
): Array<{ label: string, value: string }> | undefined {
  if (!options) return undefined
  if (Array.isArray(options)) return options.map((value) => ({ label: value, value }))
  const entries = Object.entries(options)
  return entries.length ? entries.map(([value, label]) => ({ label: String(label), value })) : undefined
}

function resolvePageField(
  typeId: string,
  key: string,
  options: PageFieldOptions,
): ResolvedPageField {
  const type = options.type ?? 'text'
  if (!PAGE_FIELD_TYPES.includes(type)) {
    throw new Error(
      `contentDashboard.types.${typeId}.fields.${key}: unknown field type "${String(type)}". Use one of ${PAGE_FIELD_TYPES.join(', ')}.`,
    )
  }
  const choices = resolveFieldOptions(options.options)
  if (type === 'select' && !choices?.length) {
    throw new Error(
      `contentDashboard.types.${typeId}.fields.${key}: a select field needs options.`,
    )
  }
  const width = options.width && PAGE_FIELD_WIDTHS.includes(options.width)
    ? options.width
    : undefined
  return {
    key,
    type,
    label: options.label?.trim() || humanizeKey(key),
    help: options.help?.trim() || undefined,
    placeholder: options.placeholder?.trim() || undefined,
    required: options.required === true,
    options: choices,
    destination: options.destination?.trim() || undefined,
    width,
  }
}

function resolveLayout(
  typeId: string,
  layout: PageTypeLayoutTab[] | undefined,
  fields: Record<string, ResolvedPageField>,
): PageTypeLayoutTab[] {
  const keys = Object.keys(fields)
  if (!layout?.length) {
    return keys.length ? [{ label: 'Fields', fields: keys }] : []
  }

  const seen = new Set<string>()
  const tabs = layout.map((tab, index) => {
    const tabFields: string[] = []
    for (const key of tab.fields ?? []) {
      if (!fields[key]) {
        throw new Error(
          `contentDashboard.types.${typeId}.layout: "${key}" is not a field of this type.`,
        )
      }
      if (seen.has(key)) {
        throw new Error(
          `contentDashboard.types.${typeId}.layout: "${key}" is listed more than once.`,
        )
      }
      seen.add(key)
      tabFields.push(key)
    }
    return { label: tab.label?.trim() || `Tab ${index + 1}`, fields: tabFields }
  })

  const rest = keys.filter((key) => !seen.has(key))
  if (rest.length) tabs.push({ label: 'Other fields', fields: rest })
  return tabs
}

function resolveCreate(typeId: string, create: PageTypeCreateOptions): ResolvedPageCreate {
  const path = create.path?.trim() ?? ''
  const segments = path.split('/')
  if (
    !path ||
    path.startsWith('/') ||
    path.includes('\0') ||
    segments.some((segment) => !segment || segment === '..' || segment === '.')
  ) {
    throw new Error(
      `contentDashboard.types.${typeId}.create.path: "${path}" must be a relative file path inside contentDir, without ".." or empty segments.`,
    )
  }

  const frontmatter: Record<string, PageTypeFrontmatterValue> = {}
  for (const [key, value] of Object.entries(create.frontmatter ?? {})) {
    if (!isFrontmatterValue(value)) {
      throw new Error(
        `contentDashboard.types.${typeId}.create.frontmatter.${key}: "${JSON.stringify(value)}" is not a string, number, boolean or a list of those. Nested values belong in the content template.`,
      )
    }
    frontmatter[key] = value
  }

  const content = create.content ?? ''
  return content
    ? { path, frontmatter, body: create.body ?? '', content }
    : { path, frontmatter, body: create.body ?? '' }
}

/** Globs that match what a create path template produces, used when `match` is omitted. */
function matchFromCreate(path: string): string[] {
  const normalized = normalizeDocumentPath(path)
  if (!normalized.includes('{')) return [normalized]
  const firstVariable = normalized.indexOf('{')
  const directory = normalized.slice(0, firstVariable)
  const lastSlash = directory.lastIndexOf('/')
  return [`${lastSlash === -1 ? '' : directory.slice(0, lastSlash + 1)}**`]
}

/**
 * Nuxt's runtime config turns every `null` and `undefined` property into `""`
 * before it reaches the app (`provideFallbackValues` in `@nuxt/schema`), so a
 * resolved type must not contain either. Optional data is left out instead;
 * this drops any that slipped through.
 */
export function withoutEmpty<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => withoutEmpty(item)) as T
  if (value === null || typeof value !== 'object') return value
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined && item !== null)
    .map(([key, item]) => [key, withoutEmpty(item)])
  return Object.fromEntries(entries) as T
}

export function resolvePageType(id: string, options: PageTypeOptions): ResolvedPageType {
  if (!PAGE_TYPE_ID.test(id)) {
    throw new Error(
      `contentDashboard.types: "${id}" is not a valid id. Use letters, digits, "-" and "_", starting with a letter or digit.`,
    )
  }

  const fields: Record<string, ResolvedPageField> = {}
  for (const [key, field] of Object.entries(options.fields ?? {})) {
    fields[key] = resolvePageField(id, key, field)
  }

  const create = options.create ? resolveCreate(id, options.create) : undefined
  // Module options arrive with null and undefined already rewritten to "", so
  // each option is read by what it is, not by whether it was set.
  const configured = (Array.isArray(options.match) ? options.match : [])
    .map(normalizeDocumentPath)
    .filter(Boolean)
  const match = configured.length ? configured : create ? matchFromCreate(create.path) : []
  // `false` hides the toggle; the key is then left out of the resolved type.
  const draftField = options.draftField === false ? undefined : options.draftField?.trim() || 'draft'
  const editorLayout = options.editorLayout && EDITOR_LAYOUTS.includes(options.editorLayout)
    ? options.editorLayout
    : undefined
  const sidebar = options.sidebar && PAGE_SIDEBAR_PLACEMENTS.includes(options.sidebar)
    ? options.sidebar
    : undefined
  const components = Array.isArray(options.components)
    ? options.components.map((name) => String(name).trim()).filter(Boolean)
    : undefined

  return withoutEmpty({
    id,
    label: options.label?.trim() || humanizeKey(id),
    icon: options.icon?.trim() || 'i-lucide-file-text',
    match: match.length ? match : create ? matchFromCreate(create.path) : [],
    draftField,
    create,
    sidebar,
    editorLayout,
    components,
    fields,
    layout: resolveLayout(id, options.layout, fields),
  })
}

export function resolvePageTypes(
  types: Record<string, PageTypeOptions> | undefined,
): ResolvedPageType[] {
  return Object.entries(types ?? {}).map(([id, options]) =>
    resolvePageType(id, options ?? {}),
  )
}

function isFrontmatterValue(value: unknown): value is PageTypeFrontmatterValue {
  const scalar = (item: unknown) =>
    typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
  return scalar(value) || (Array.isArray(value) && value.every(scalar))
}

/** Fills the `{…}` variables of a frontmatter value, inside lists too. */
function fillFrontmatterValue(
  value: PageTypeFrontmatterValue,
  values: TemplateValues,
): PageTypeFrontmatterValue {
  if (typeof value === 'string') return fillTemplate(value, values)
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === 'string' ? fillTemplate(item, values) : item))
  }
  return value
}

function starterData(create: ResolvedPageCreate, values: TemplateValues, path: string): string {
  const frontmatter = Object.fromEntries(
    Object.entries(create.frontmatter).map(([key, value]) => [
      key,
      fillFrontmatterValue(value, values),
    ]),
  )
  const body = fillTemplate(create.body, values)
  const extension = path.slice(path.lastIndexOf('.')).toLowerCase()

  if (extension === '.json' || extension === '.yml' || extension === '.yaml') {
    if (!Object.keys(frontmatter).length) return body
    return extension === '.json'
      ? `${JSON.stringify(frontmatter, null, 2)}\n`
      : `${stringify(frontmatter).trimEnd()}\n`
  }

  const yaml = Object.keys(frontmatter).length
    ? `---\n${stringify(frontmatter).trimEnd()}\n---\n`
    : ''
  return `${yaml}${body}`
}

/**
 * The path and first content a new document of this type gets, or `null` when
 * the type has no create template.
 */
export function starterDocument(
  type: ResolvedPageType,
  values: TemplateValues,
): { path: string, content: string } | null {
  const create = type.create
  if (!create) return null
  const path = normalizeDocumentPath(fillTemplate(create.path, values))
  const content =
    create.content !== undefined
      ? fillTemplate(create.content, values)
      : starterData(create, values, path)
  return { path, content }
}

/**
 * Picks the most fitting editor layout for a document when the page type does
 * not specify one explicitly: JSON/YAML files open as structured forms, photo
 * types open media-first, and Markdown documents open in the 2/3 + 1/3
 * editorial layout.
 */
export function defaultEditorLayout(
  path: string,
  type: ResolvedPageType | null,
): EditorLayout {
  if (type?.editorLayout && EDITOR_LAYOUTS.includes(type.editorLayout)) {
    return type.editorLayout
  }
  if (/\.(?:json|ya?ml)$/i.test(path)) return 'form'
  if (type && Object.values(type.fields).some((field) => field.key === 'image' && field.type === 'media')) {
    return 'media'
  }
  return 'editorial'
}

/** Produces a clean `PageTypeOptions` JSON block for pasting into config. */
export function serializePageTypeConfig(type: ResolvedPageType): string {
  const fields: Record<string, PageFieldOptions> = {}
  for (const [key, field] of Object.entries(type.fields)) {
    const entry: PageFieldOptions = {}
    if (field.type !== 'text') entry.type = field.type
    if (field.label !== humanizeKey(key)) entry.label = field.label
    if (field.help) entry.help = field.help
    if (field.placeholder) entry.placeholder = field.placeholder
    if (field.required) entry.required = true
    if (field.width) entry.width = field.width
    if (field.destination) entry.destination = field.destination
    if (field.options?.length) {
      entry.options = field.options.every((opt) => opt.label === opt.value)
        ? field.options.map((opt) => opt.value)
        : Object.fromEntries(field.options.map((opt) => [opt.value, opt.label]))
    }
    fields[key] = entry
  }

  const config: PageTypeOptions = {
    label: type.label,
    icon: type.icon,
    match: type.match,
    ...(type.sidebar ? { sidebar: type.sidebar } : {}),
    ...(type.editorLayout ? { editorLayout: type.editorLayout } : {}),
    ...(type.components ? { components: type.components } : {}),
    ...(type.draftField === undefined ? { draftField: false } : type.draftField !== 'draft' ? { draftField: type.draftField } : {}),
    fields,
    ...(type.layout.length ? { layout: type.layout } : {}),
  }
  return JSON.stringify({ [type.id]: config }, null, 2)
}

/**
 * Merges a browser-saved Layout Studio override over the latest configured
 * blueprint so user customisations survive while newly added code fields and
 * sections appear automatically.
 */
export function mergePageTypeOverride(
  base: ResolvedPageType,
  override: ResolvedPageType,
): ResolvedPageType {
  const mergedFields: Record<string, ResolvedPageField> = {
    ...override.fields,
  }
  const mergedLayout = (
    override.layout.length
      ? override.layout
      : Object.keys(override.fields).length
        ? [{ label: 'Fields', fields: Object.keys(override.fields) }]
        : []
  ).map((section) => ({
    label: section.label,
    fields: [...section.fields],
  }))

  const listed = new Set(mergedLayout.flatMap((section) => section.fields))

  for (const [key, field] of Object.entries(base.fields)) {
    if (Object.prototype.hasOwnProperty.call(mergedFields, key)) continue
    mergedFields[key] = { ...field }
    if (listed.has(key)) continue
    const baseSection = base.layout.find((section) =>
      section.fields.includes(key),
    )
    const sectionLabel = baseSection?.label ?? 'Fields'
    const existingSection = mergedLayout.find(
      (section) => section.label === sectionLabel,
    )
    if (existingSection) {
      existingSection.fields.push(key)
    } else {
      mergedLayout.push({ label: sectionLabel, fields: [key] })
    }
    listed.add(key)
  }

  return {
    ...base,
    ...override,
    fields: mergedFields,
    layout: mergedLayout,
  }
}
