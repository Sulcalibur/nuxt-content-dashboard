# Decision log: nuxt-content-dashboard

Append-only. Newest row at the bottom; IDs are never reused or renumbered.

| ID | Date | Area | Decision | Why | Impact / follow-up |
| --- | --- | --- | --- | --- | --- |
| DR-001 | 2026-12-13 | Tooling | The repo is the publishable `nuxt-content-dashboard` module and the former app lives in `playground/` | The product is a reusable module; the app is how it is proven on real content, not what gets published | Root `package.json` is the module package; `playground/` has no package.json and resolves dependencies from the root |
| DR-002 | 2026-12-13 | Nuxt modules | The module uses `configKey: 'contentDashboard'` with inline option defaults (`adminPath`, `password`, `sessionSecret`, `uploadsDir`, `maxUploadSize`) | Inline defaults are visible in the type and testable without a Nuxt build; a separate schema can come later if validation is needed | Any new option must be added to `ModuleOptions`, `defaults` and the README table together |
| DR-003 | 2026-12-13 | Tooling | TypeScript is pinned to `^5.9.3` instead of the latest 7.0 | `@nuxt/module-builder`, `vue-tsc`/`@volar` and `typescript-eslint` do not support TypeScript 7 yet | Revisit once those packages declare TS 7 support |
| DR-004 | 2026-12-13 | Tooling | `@nuxt/kit` is a runtime dependency; `better-sqlite3` stays a dev dependency | The built module imports `@nuxt/kit` at runtime, so consumers must get it from the package. `better-sqlite3` is an optional peer of `@nuxt/content` that only the playground needs | `@nuxt/kit` must stay external in the module build; do not move it to devDependencies |
| DR-005 | 2026-12-13 | Tooling | ESLint uses `@nuxt/eslint-config/flat` with stylistic rules off; Prettier owns formatting | The `@nuxt/eslint` module only generates its config inside a Nuxt app's `.nuxt` directory, which would make `pnpm lint` depend on a prepare step | `eslint.config.mjs` appends one scoped override for Nuxt route component names |
| DR-006 | 2026-12-13 | Auth | `sessionSecret` defaults to `undefined` for now; `NUXT_CONTENT_DASHBOARD_*` env vars are read at module setup as fallbacks | No dashboard or session code exists yet, so there is nothing to derive or validate a secret against | The next agent must derive or require a secret before signing cookies, per `docs/SPEC.md` |
