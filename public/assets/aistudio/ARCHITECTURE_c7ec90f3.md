# ARCHITECTURE.md — AI Quota Hub

## Data Flow

1. **Alur Proxy (OpenCode -> Upstream):**
   `OpenCode` -> `POST /proxy/:slug/v1/chat/completions` -> `Concurrency Guard` -> `Decrypt API Key` -> `Upstream Provider (SSE/JSON)` -> `Stream Pipe ke OpenCode` + `Extract Header/Usage` -> `SQLite (request_logs + quota_snapshots)`.
2. **Alur Auto-Failover:**
   `OpenCode` -> `POST /proxy/auto/v1/chat/completions` -> `Select Provider by Priority (not in cooldown & < max_concurrent)` -> jika `429`/`502`/`503` sebelum byte pertama, tandai cooldown lalu ulangi ke provider berikutnya.
3. **Alur Polling API (`api_poll`):**
   `Dashboard Refresh / Interval` -> `POST /api/providers/:id/poll` -> `Adapter CoArena / OpenRouter / Generic JSON Path` -> `SQLite (quota_snapshots)`.
4. **Alur Dashboard UI:**
   `Browser` -> `GET /api/overview` & `GET /api/logs` -> `Server Aggregate SQLite` -> `Render Cards + Recharts`.

## Directory Structure

```text
ai-quota-hub/
├── data/                         # File SQLite (di-gitignore)
│   └── ai-quota-hub.db
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── ENGINEERING.md
│   ├── CODING_RULES.md
│   └── ROADMAP.md
├── src/
│   ├── app/
│   │   ├── layout.tsx            # Root layout dark theme
│   │   ├── page.tsx              # Dashboard Overview (cards + charts)
│   │   ├── providers/
│   │   │   └── page.tsx          # CRUD provider & + Add Provider form
│   │   ├── logs/
│   │   │   └── page.tsx          # Tabel riwayat request & filter
│   │   ├── api/
│   │   │   ├── overview/route.ts # Agregat dashboard per provider
│   │   │   ├── providers/
│   │   │   │   ├── route.ts      # GET list, POST create
│   │   │   │   └── [id]/
│   │   │   │       ├── route.ts  # GET detail, PATCH update, DELETE
│   │   │   │       ├── test/route.ts  # Test koneksi /models
│   │   │   │       └── poll/route.ts  # Trigger api_poll manual
│   │   │   └── logs/route.ts     # GET request_logs paginated
│   │   └── proxy/
│   │       ├── auto/v1/[...path]/route.ts     # Auto-failover router
│   │       └── [slug]/v1/[...path]/route.ts   # Single-provider proxy
│   ├── components/
│   │   ├── ProviderCard.tsx
│   │   ├── ProviderFormModal.tsx
│   │   ├── UsageChart.tsx
│   │   └── LogsTable.tsx
│   └── lib/
│       ├── env.ts                # Validasi env (ENCRYPTION_KEY)
│       ├── db.ts                 # Koneksi SQLite WAL + schema + seed
│       ├── crypto.ts             # AES-256-GCM encrypt/decrypt
│       ├── validators.ts         # Schema Zod
│       ├── quota-parsers.ts      # Parser header_track & api_poll JSON path
│       ├── proxy-core.ts         # Forwarder SSE, TTFT, tok/s, concurrency map
│       └── failover.ts           # Selection & cooldown tracker in-memory
├── .env.example
├── .gitignore
└── GEMINI.md
```

## Module Integration Points
- `proxy-core.ts` bergantung pada `db.ts`, `crypto.ts`, `quota-parsers.ts`, dan `failover.ts`.
- `api/overview/route.ts` hanya membaca data agregat SQLite dan status in-memory dari `failover.ts`.
- Seluruh halaman UI hanya memanggil `/api/*`, tidak pernah mengakses `db.ts` secara langsung di client component.
