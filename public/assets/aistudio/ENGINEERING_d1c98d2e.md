# ENGINEERING.md — Database Schema & API Contracts

## Database Tables (SQLite WAL)

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS providers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  api_key_enc TEXT,
  api_key_hint TEXT,
  default_model TEXT,
  monitor_mode TEXT NOT NULL CHECK(monitor_mode IN ('api_poll', 'header_track', 'usage_local')),
  quota_config_json TEXT,
  status_url TEXT,
  manual_limit_tokens INTEGER,
  manual_limit_rpd INTEGER,
  manual_limit_rpm INTEGER,
  max_concurrent INTEGER NOT NULL DEFAULT 5,
  timeout_sec INTEGER NOT NULL DEFAULT 120,
  priority INTEGER NOT NULL DEFAULT 100,
  ref_input_cost_per_m REAL NOT NULL DEFAULT 0.15,
  ref_output_cost_per_m REAL NOT NULL DEFAULT 0.60,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quota_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK(source IN ('api_poll', 'header_track', 'manual_baseline')),
  quota_limit INTEGER,
  quota_used INTEGER,
  quota_remaining INTEGER,
  reset_at TEXT,
  raw_json TEXT,
  recorded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS request_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  model TEXT,
  endpoint TEXT,
  status_code INTEGER NOT NULL,
  is_stream INTEGER NOT NULL DEFAULT 0,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  ttft_ms INTEGER,
  duration_ms INTEGER,
  tok_per_sec REAL,
  error_code TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_logs_provider_created ON request_logs(provider_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_snapshots_provider_recorded ON quota_snapshots(provider_id, recorded_at DESC);
```

## Internal API Contracts

### `GET /api/overview`
- Response 200:
```json
{
  "summary": {
    "requests_today": 42,
    "tokens_today": 1250000,
    "success_rate": 98.5,
    "saved_usd": 2.58
  },
  "providers": [
    {
      "id": 1,
      "slug": "100milionseek",
      "name": "100milionseek",
      "monitor_mode": "header_track",
      "default_model": "deepseek-v4.1-flash-free",
      "has_api_key": true,
      "api_key_hint": "••••9a1f",
      "is_enabled": true,
      "running_now": 0,
      "max_concurrent": 5,
      "cooldown_until": null,
      "quota": {
        "limit": 200000000,
        "used": 16521171,
        "remaining": 183478829,
        "reset_at": null
      },
      "stats_today": {
        "requests": 12,
        "tokens": 410000,
        "errors_429": 0,
        "avg_ttft_ms": 2100,
        "avg_tok_per_sec": 89.7
      }
    }
  ]
}
```

### `POST /api/providers`
- Request: Validasi Zod (`slug` lowercase kebab-case, `base_url` valid HTTP/HTTPS, `monitor_mode` enum, `timeout_sec` 10-900).
- Response: 201 dengan objek provider tanpa `api_key_enc`, 400 jika validasi gagal, 409 jika `slug` duplikat.

### `PATCH /api/providers/:id`
- Mengubah konfigurasi provider. Jika field `api_key` dikirim kosong/undefined, key lama tidak ditimpa.
- Response: 200, 400, 404.

### `DELETE /api/providers/:id`
- Response: 200, 404.

### `POST /api/providers/:id/test`
- Memanggil `GET {base_url}/models` dengan key terdekripsi (timeout 10s).
- Response 200: `{ "ok": true, "status": 200, "latency_ms": 340, "model_count": 12 }`.

### `POST /api/providers/:id/poll`
- Menjalankan adapter `api_poll` untuk provider tersebut dan menyimpan ke `quota_snapshots`.
- Response 200: snapshot terbaru; 400 jika `monitor_mode !== 'api_poll'`.

### `GET /api/logs?providerId=&status=&limit=50&offset=0`
- Response 200: `{ "items": [...], "total": 149 }`.

## Proxy Endpoint Contracts
- `ALL /proxy/:slug/v1/:path*` — Meneruskan request ke `{provider.base_url}/:path*`. Mengembalikan error JSON standar OpenAI (`{ error: { message, type, code } }`) jika provider tidak ditemukan (404), API key belum diisi (401), atau `max_concurrent` penuh (429).
- `POST /proxy/auto/v1/chat/completions` — Memilih provider aktif berdasarkan `priority ASC` yang bebas cooldown.

## Security & Validation Rules
- Wajib validasi `ENCRYPTION_KEY` (32-byte hex/base64) di `src/lib/env.ts`.
- Jangan pernah mengembalikan `api_key_enc` atau plaintext API key ke frontend.
- Semua query SQL wajib menggunakan prepared statements (`better-sqlite3`).
- Masukkan `.env.local` dan `data/` ke `.gitignore`.
