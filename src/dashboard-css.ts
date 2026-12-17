/**
 * Styles the module adds to the app but scopes to the dashboard's pages with
 * the class the admin pages put on `<html>` (`nuxt-content-dashboard-page`):
 *
 * - The dashboard paints its own surface. A host often styles `body` for its
 *   public site (a light paper colour, for example) while the dashboard's
 *   main panel is transparent. In dark mode the theme's text is light, so a
 *   light host background left the panel unreadable. `--ui-bg` and
 *   `--ui-text` are Nuxt UI's theme tokens, so the surface follows the theme.
 * - `color-scheme`, so native controls (date pickers, scrollbars, form
 *   controls) match the theme instead of staying light.
 * - In dark mode, `--ui-text-dimmed` is a step lighter than Nuxt UI's default
 *   slate-500, which is 3.7:1 on the surface and 3.1:1 on the selected row:
 *   folder headers, counts, file extensions and footer stats were hard to
 *   read. This value is 5.8:1 on the surface and 4.7:1 on the selected row,
 *   and still darker than `--ui-text-muted`. Light mode is left alone.
 * - Nuxt DevTools' floating toggle (`devframes-dock-embedded`) is hidden; it
 *   landed on top of the dashboard's own controls. The rest of the host app
 *   keeps DevTools.
 */
export const DASHBOARD_STYLESHEET = 'nuxt-content-dashboard.css'

export const dashboardCss = [
  'html.nuxt-content-dashboard-page { background-color: var(--ui-bg); color-scheme: light; }',
  'html.nuxt-content-dashboard-page.dark { color-scheme: dark; --ui-text-dimmed: oklch(0.66 0.042 257); }',
  'html.nuxt-content-dashboard-page body { background-color: var(--ui-bg); color: var(--ui-text); }',
  'html.nuxt-content-dashboard-page, html.nuxt-content-dashboard-page body { overflow-x: clip; }',
  'html.nuxt-content-dashboard-page ::selection { background: color-mix(in oklab, var(--ui-primary) 22%, transparent); color: var(--ui-text-highlighted); }',
  'html.nuxt-content-dashboard-page input, html.nuxt-content-dashboard-page textarea { caret-color: var(--ui-primary); }',
  '.nuxt-content-dashboard-page devframes-dock-embedded { display: none !important; }',
].join('\n')
