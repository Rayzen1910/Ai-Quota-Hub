# CODING_RULES.md — AI Agent Conventions

## Naming & Style
- File komponen React: `PascalCase.tsx` (`ProviderCard.tsx`).
- File utilitas/library: `kebab-case.ts` (`quota-parsers.ts`).
- Variabel/fungsi: `camelCase`; konstanta: `UPPER_SNAKE_CASE`.
- Wajib TypeScript strict mode (`noImplicitAny`, hindari `any`).

## Architecture Rules & Anti-Patterns
- Jangan hardcode URL, model, atau nama header provider di dalam `proxy-core.ts`; baca dari `quota_config_json` milik provider di DB.
- Jangan buffer seluruh SSE stream di memori; pipe chunk langsung ke `ReadableStream` sambil membaca metadata `usage` di chunk terakhir.
- Jangan simpan API key plaintext di DB, log, atau localStorage browser.
- Jangan melakukan `fetch` ke SQLite/upstream dari React Client Components.
- Tangani setiap kegagalan upstream dengan format status HTTP yang akurat (`400`/`401`/`404`/`429`/`502`/`503`).

## Context Isolation & Atomic Commits
- Kerjakan **satu tugas atomik per sesi chat baru**.
- Baca `PRD.md`, `ENGINEERING.md`, dan `CODING_RULES.md` hanya yang relevan dengan file target.
- Verifikasi dengan `npx tsc --noEmit`, `npm test`, dan `npm run build` sebelum commit (maks 2 percobaan auto-fix).
- Gunakan format Conventional Commits untuk setiap perubahan logis:
  - `feat(db): add sqlite schema and 7-provider seed`
  - `feat(proxy): implement sse pass-through and header parser`
  - `feat(ui): build provider management modal`
  - `fix(proxy): enforce timeout and concurrency guard`
