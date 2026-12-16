import { describe, expect, it } from 'vitest'
import { DASHBOARD_STYLESHEET, dashboardCss } from '../src/dashboard-css'

describe('dashboardCss', () => {
  it('adds a stylesheet file to the build', () => {
    expect(DASHBOARD_STYLESHEET).toBe('nuxt-content-dashboard.css')
  })

  it('scopes every rule to the dashboard pages', () => {
    const rules = dashboardCss.split('\n').filter(Boolean)
    expect(rules.length).toBeGreaterThan(0)
    for (const rule of rules) {
      expect(rule, rule).toContain('nuxt-content-dashboard-page')
    }
  })

  it('paints the dashboard surface and text with the Nuxt UI theme tokens', () => {
    // A light host `body` must not show through a transparent panel in dark mode.
    expect(dashboardCss).toContain(
      'html.nuxt-content-dashboard-page { background-color: var(--ui-bg); color-scheme: light; }',
    )
    expect(dashboardCss).toContain(
      'html.nuxt-content-dashboard-page body { background-color: var(--ui-bg); color: var(--ui-text); }',
    )
  })

  it('tells the browser the scheme so native controls match the theme', () => {
    expect(dashboardCss).toMatch(/html\.nuxt-content-dashboard-page \{[^}]*color-scheme: light/)
    expect(dashboardCss).toContain('html.nuxt-content-dashboard-page.dark { color-scheme: dark;')
  })

  it('raises text-dimmed in dark mode for legible small labels', () => {
    const dark = dashboardCss.split('\n').find((rule) => rule.startsWith('html.nuxt-content-dashboard-page.dark '))
    expect(dark).toContain('--ui-text-dimmed: oklch(0.66 0.042 257)')
    // Only dark mode changes the token; light mode keeps Nuxt UI's values.
    expect(dashboardCss.match(/--ui-text-dimmed/g)).toHaveLength(1)
  })

  it('hides the Nuxt DevTools toggle', () => {
    expect(dashboardCss).toContain(
      '.nuxt-content-dashboard-page devframes-dock-embedded { display: none !important; }',
    )
  })
})
