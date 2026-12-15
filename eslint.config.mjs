// @ts-check
import { createConfigForNuxt } from '@nuxt/eslint-config/flat'

// Run `npx @eslint/config-inspector` to inspect the resolved config interactively
export default createConfigForNuxt({
  features: {
    // Rules for module authors
    tooling: true,
    // Formatting is handled by Prettier
    stylistic: false,
  },
  dirs: {
    src: ['./playground'],
  },
}).append({
  // Nuxt route components are named after their routes (`index`,
  // `[...slug]`) and layouts after their slot (`default`), so the
  // multi-word rule does not apply to them.
  files: [
    'playground/app/pages/**/*.vue',
    'playground/app/layouts/**/*.vue',
    'src/runtime/app/pages/**/*.vue',
  ],
  rules: {
    'vue/multi-word-component-names': 'off',
  },
})
