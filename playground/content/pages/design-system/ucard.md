---
title: UCardFlexible Component
description: Design system documentation for the UCardFlexible workspace listing card
---

## Overview

`UCardFlexible` is the primary card component for displaying workspace listings. It replaced the old `UCard` wrapper pattern and is used on the homepage featured scroll and the browse/search page.

---

## Anatomy

```
┌─────────────────────────────┐
│                             │  ← 4:3 aspect-ratio image
│         [Image]             │     NuxtImg, lazy-loaded
│                             │     scale(1.04) on card hover
│  ┌─────────────────┐        │
│  │ From £X/hr      │        │  ← Price badge: white pill, bottom-left
│  └─────────────────┘        │     badgePop animation on mount
│  ████████████████████████   │  ← Bottom gradient h-24 from-black/55
└─────────────────────────────┘     (keeps price badge readable)
│ 📍 Location name      ★ 4.8 │  ← Location (left) + star rating (right)
│                             │
│ Workspace Name              │  ← font-bold, 2-line clamp
│                             │
│ [wifi] [coffee] [+2]        │  ← Amenity tag pills, up to 3 shown
└─────────────────────────────┘
```

---

## Props

| Prop | Type | Default | Notes |
|---|---|---|---|
| `imageSrc` | `string` | — | Falls back to Unsplash workspace photo if empty |
| `imageAlt` | `string` | — | Required for accessibility |
| `title` | `string` | — | Workspace name |
| `secondaryDescription` | `string` | `''` | Used as location label |
| `priceHourly` | `number` | `undefined` | Renders "From £X/hr" badge |
| `statsLabel` | `string` | `''` | Overrides price display if provided |
| `tags` | `string[]` | `[]` | Amenity labels — first 3 shown, rest collapsed to "+N" |
| `showSecondaryDescription` | `boolean` | `false` | Must be `true` to show location |
| `showTags` | `boolean` | `false` | Must be `true` to show tag pills |

### Deprecated Props

- `compactOnHome` — no longer does anything; kept for backwards compatibility only

---

## Events

| Event | Payload | Description |
|---|---|---|
| `select` | — | Emitted on card click or Enter/Space keydown |
| `details` | — | Available but rarely used directly |

---

## Visual Tokens

```css
/* Card shell */
border: 1px solid var(--border-light, #e2e8f0);
border-radius: 1rem; /* rounded-2xl */
box-shadow: 0 1px 4px rgba(14, 14, 82, 0.05), 0 2px 8px rgba(14, 14, 82, 0.04);

/* Hover */
transform: translateY(-5px);
box-shadow: 0 12px 32px rgba(14, 14, 82, 0.12), 0 3px 10px rgba(14, 14, 82, 0.07);

/* Tag pills */
background: color-mix(in srgb, #0b0b0c 8%, transparent);
color: #0b0b0c;
border: 1px solid color-mix(in srgb, #0b0b0c 18%, transparent);
font-size: 10px; font-weight: 600;
```

---

## Animations

| Element | Animation | Details |
|---|---|---|
| Price badge | `badgePop` | scale 0.6→1.08→1, 0.15s delay, 450ms spring |
| Star icon | `starPop` on card hover | scale 1→1.35→0.9→1 + slight rotate, 500ms |
| Tag pills | `translateX(2px)` on card hover | 180ms ease |
| Card image | `scale(1.04)` on card hover | 500ms ease |

---

## Accessibility

- `role="article"` on the card root
- `aria-label="Workspace: {title}"` on root
- Keyboard accessible: `tabindex="0"`, responds to `Enter` and `Space`
- `focus-visible:outline-2 focus-visible:outline-[#0b0b0c] focus-visible:outline-offset-2`
- Bottom gradient overlay and star SVG marked `aria-hidden="true"`

---

## Usage Example

```vue
<UCardFlexible
  :image-src="workspace.image"
  :image-alt="workspace.name"
  :title="workspace.name"
  :secondary-description="workspace.city"
  :show-secondary-description="true"
  :price-hourly="workspace.priceHourly"
  :tags="workspace.amenities"
  :show-tags="true"
  @select="openWorkspace(workspace.id)"
/>
```

---

## Grid Usage

```vue
<!-- Homepage featured scroll (horizontal) -->
<div class="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory">
  <div v-for="ws in featured" class="snap-start flex-shrink-0 w-72 sm:w-80">
    <UCardFlexible ... />
  </div>
</div>

<!-- Browse page grid -->
<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
  <UCardFlexible v-for="ws in results" ... />
</div>
```

---

## Notes

- Rating is currently hardcoded at **4.8** — update when review data is available from the API.
- Fallback image: `https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=600&q=75`
- Image dimensions default to `800×600` — override with `:image-width` / `:image-height` if needed.
