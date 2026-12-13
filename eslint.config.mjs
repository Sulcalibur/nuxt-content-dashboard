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
  // `[...slug]`), so the multi-word rule does not apply to pages.
  files: ['playground/app/pages/**/*.vue'],
  rules: {
    'vue/multi-word-component-names': 'off',
  },
})
