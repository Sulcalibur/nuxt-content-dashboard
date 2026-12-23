/**
 * What the component palette offers. Shared by the module (which discovers
 * the host's content components at build time) and the editor.
 */

/** A prop the insert form offers for a component. */
export interface PaletteProp {
  name: string
  type: 'string' | 'number' | 'boolean' | 'image' | 'json'
  required: boolean
  /** Allowed values, when the prop is a union of string literals. */
  options?: string[]
}

export interface PaletteComponent {
  /** Name to write in Markdown (`::name`). */
  name: string
  /** Shown in the palette. */
  label: string
  description?: string
  props: PaletteProp[]
  /** Named slots, in the order they appear in the source. */
  slots: string[]
  /** True when the component defines a default `<slot />` or `<ContentSlot />`. */
  hasDefaultSlot?: boolean
  /** `content`: found in the host's `components/content/`; `option`: from module options. */
  source: 'content' | 'option'
}

/** A palette entry written by hand in `contentDashboard.components`. */
export interface PaletteComponentOption {
  /** Name to write in Markdown (`::name`). */
  name: string
  /** Shown in the palette; defaults to the name. */
  label?: string
  description?: string
  /** Props to offer in the insert form, by type. */
  props?: Record<string, PaletteProp['type']>
  /** Named slots to offer. */
  slots?: string[]
  /** True when the component accepts default slot content. */
  hasDefaultSlot?: boolean
}
