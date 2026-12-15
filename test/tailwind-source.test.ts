import { describe, expect, it } from 'vitest'
import { tailwindSourcePlugin } from '../src/tailwind-source'

const plugin = tailwindSourcePlugin('/app/node_modules/nuxt-content-dashboard/dist/runtime/app')
const transform = (code: string, id: string) => plugin.transform(code, id)

describe('tailwindSourcePlugin', () => {
  it('adds the source to the stylesheet that imports Tailwind', () => {
    const result = transform('@import "tailwindcss";\n', '/app/assets/main.css')
    expect(result).toEqual({
      code: '@import "tailwindcss";\n\n@source "/app/node_modules/nuxt-content-dashboard/dist/runtime/app";\n',
      map: null,
    })
  })

  it('handles a query string and single quotes', () => {
    const result = transform("@import 'tailwindcss';", '/app/assets/main.css?direct')
    expect(result?.code).toContain('@source "/app/node_modules/nuxt-content-dashboard/dist/runtime/app";')
  })

  it('leaves everything else alone', () => {
    expect(transform('@import "tailwindcss";', '/app/app.vue')).toBeNull()
    expect(transform('.card { color: red }', '/app/assets/other.css')).toBeNull()
    expect(transform('export default {}', '/app/main.ts')).toBeNull()
  })

  it('does not add the source twice', () => {
    const once = transform('@import "tailwindcss";', '/app/assets/main.css')!.code
    expect(transform(once, '/app/assets/main.css')).toBeNull()
  })

  it('writes Windows paths with forward slashes', () => {
    const windows = tailwindSourcePlugin('C:\\app\\node_modules\\nuxt-content-dashboard\\dist\\runtime\\app')
    const result = windows.transform('@import "tailwindcss";', 'C:/app/assets/main.css')
    expect(result?.code).toContain('@source "C:/app/node_modules/nuxt-content-dashboard/dist/runtime/app";')
  })
})
