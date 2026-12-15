/**
 * Tailwind v4 only scans the host app by default, so the dashboard's own
 * components need a `@source`. Instead of asking the host to add the line,
 * this Vite plugin adds it to the stylesheet that imports Tailwind, which is
 * where a hand-written `@source` would go. A separate stylesheet is not an
 * option: the dev server does not pick sources up from one.
 */
export function tailwindSourcePlugin(directory: string) {
  // CSS strings use forward slashes, on every platform.
  const source = `@source "${directory.replace(/\\/g, '/')}";`

  return {
    name: 'nuxt-content-dashboard:tailwind-source',
    // Before the Tailwind plugin reads the stylesheet.
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      if (!/\.css(?:$|\?)/.test(id)) return null
      if (!/@import\s+["']tailwindcss["']/.test(code)) return null
      if (code.includes(source)) return null
      return { code: `${code}\n${source}\n`, map: null }
    },
  }
}
