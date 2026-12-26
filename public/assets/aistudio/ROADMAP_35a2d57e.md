# ROADMAP.md — Atomic Task Execution Plan

Setiap step dikerjakan di **1 chat window baru** secara berurutan.

1. **Bootstrap Proyek & Env** — Setup Next.js App Router + TypeScript + Tailwind + Vitest + `.gitignore` + `.env.example` + `src/lib/env.ts` + `src/lib/crypto.ts` (+ unit test crypto).
2. **Database & Seed 7 Provider** — Buat `src/lib/db.ts` (SQLite WAL, schema 3 tabel, indeks, idempotent seed 7 provider awal) + `src/lib/validators.ts`.
3. **Quota Header & JSON Path Parser** — Buat `src/lib/quota-parsers.ts` untuk `header_track` (`100milionseek` `x-quota-*`, `Groq` `x-ratelimit-*`), `api_poll` (CoArena & OpenRouter), dan unit test Vitest.
4. **CRUD API Providers** — Implementasi `src/app/api/providers/route.ts`, `[id]/route.ts`, `[id]/test/route.ts`, dan `[id]/poll/route.ts` dengan enkripsi & masking API key.
5. **Proxy Core & Concurrency Guard** — Buat `src/lib/proxy-core.ts`, `src/lib/failover.ts`, dan Route Handler `/proxy/[slug]/v1/[...path]/route.ts` dengan SSE streaming, TTFT, tok/s, timeout 600s, dan pencatatan `request_logs`.
6. **Auto-Failover Router** — Buat `/proxy/auto/v1/[...path]/route.ts` dengan pemilihan prioritas dan cooldown otomatis saat `429`/`502`/`503`.
7. **API Overview & Logs** — Implementasi `src/app/api/overview/route.ts` (agregasi harian, estimasi `saved_usd`, sisa kuota) dan `src/app/api/logs/route.ts`.
8. **Dashboard UI (`/`):** — Buat `src/app/layout.tsx`, `src/app/page.tsx`, `ProviderCard.tsx`, dan `UsageChart.tsx` (Recharts).
9. **Halaman Providers & Logs (`/providers`, `/logs`)** — Buat form `+ Add Provider` / edit modal (`ProviderFormModal.tsx`), tombol test/poll, dan tabel riwayat (`LogsTable.tsx`).
10. **Final QA & OpenCode Integration** — Verifikasi end-to-end dengan contoh konfigurasi `opencode.json` mengarah ke `http://localhost:3000/proxy/<slug>/v1`, jalankan `npm test`, `npx tsc --noEmit`, `npm run build`.
