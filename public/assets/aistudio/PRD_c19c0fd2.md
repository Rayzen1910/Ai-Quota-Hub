# PRD — AI Quota Hub

## 1. Overview
- **Masalah yang diselesaikan:** Developer yang menggunakan banyak provider AI gratis dan OpenAI-compatible di OpenCode kesulitan memantau sisa kuota, batas rate limit (RPM/RPD/TPD), kecepatan respons (`tok/s` & `TTFT`), dan error `429` karena setiap provider memiliki mekanisme pelacakan yang berbeda (API endpoint saldo, HTTP response header, atau hanya dashboard web).
- **Tujuan utama aplikasi:**
  1. Menyediakan satu proxy lokal OpenAI-compatible (`/proxy/:slug/v1/*`) di antara OpenCode dan seluruh provider AI.
  2. Menampilkan sisa kuota, status kesehatan, kecepatan, dan riwayat error setiap provider dalam satu dashboard lokal real-time.
  3. Memungkinkan penambahan, pengeditan, dan pengujian provider baru secara dinamis melalui UI tanpa mengubah kode atau me-restart server.
  4. Menyediakan routing auto-failover (`/proxy/auto/v1/*`) yang otomatis mengalihkan request ke provider cadangan saat provider utama terkena `429`, `502`, atau `503`.
- **Pengguna:** Solo developer (Fatar) yang menjalankan OpenCode Desktop/CLI di komputer lokal (Windows) dengan banyak API key gratis maupun berbayar ringan.
- **Ukuran keberhasilan (high-level):**
  - 7 provider awal (`100milionseek`, `CoArena`, `OpenRouter`, `Groq`, `Google AI Studio`, `NVIDIA NIM`, `FreeAI.com`) langsung terdaftar dan siap dipantau dalam satu layar.
  - Penambahan provider baru lewat form UI selesai dalam waktu kurang dari 1 menit tanpa menyentuh kode maupun restart server.
  - Pencatatan token lokal dan pembacaan header `x-quota-*` / `x-ratelimit-*` akurat sesuai respons asli provider.
  - Streaming SSE ke OpenCode berjalan stabil tanpa memutus koneksi pada timeout panjang (`>= 600` detik).

## 2. Requirements
### Fungsional
- Proxy lokal meneruskan `POST /proxy/:slug/v1/chat/completions` dan `GET /proxy/:slug/v1/models` secara streaming (SSE) maupun non-streaming.
- Sistem mendukung 3 mode pemantauan kuota berbasis konfigurasi (config-driven): `api_poll`, `header_track`, dan `usage_local`.
- CRUD penuh untuk provider (Tambah, Edit, Aktif/Nonaktif, Hapus, Test Connection, Trigger Poll manual) melalui UI.
- Penyimpanan riwayat setiap request (`model`, `endpoint`, `status_code`, `is_stream`, `prompt_tokens`, `completion_tokens`, `ttft_ms`, `tok_per_sec`, `duration_ms`, `error_code`, `created_at`).
- Perhitungan otomatis `Saved so far ($)` berdasarkan tarif referensi per provider (default: `$0.15 / 1M` input, `$0.60 / 1M` output).
- Endpoint terpadu `/proxy/auto/v1/chat/completions` untuk auto-failover berdasarkan urutan prioritas (`priority ASC`) dan masa cooldown otomatis.
- Reset otomatis penghitung pemakaian harian sesuai zona reset provider (UTC atau waktu lokal).
- Masking API key otomatis di semua respons API ke frontend (hanya menampilkan hint 4 karakter terakhir).

### Non-fungsional
- **UX:** Tampilan ringkas, dark-mode first, mobile-responsive, kontras tinggi, dan mudah dipindai dalam hitungan detik (kartu status + progress bar kuota + grafik tren).
- **Persistensi:** Seluruh konfigurasi provider, snapshot kuota, dan log request tersimpan lokal di SQLite mode `WAL` agar aman terhadap request paralel.
- **Konsistensi angka:** Semua agregasi token, success rate, rata-rata TTFT, `tok/s`, dan `saved_usd` dihitung server-side dari SQLite sehingga angka di kartu ringkasan, grafik, dan tabel log selalu konsisten.
- **Keamanan:** API key hanya disimpan di backend dalam bentuk terenkripsi AES-256-GCM menggunakan `ENCRYPTION_KEY` di `.env.local`; file `.env.local` dan `data/*.db` wajib di-gitignore.
- **Performa:** Overhead proxy `< 20 ms` untuk request non-streaming; streaming SSE langsung di-pipe (`ReadableStream`) tanpa buffering seluruh body di memori.
- **Deployment:** Berjalan lokal di `http://localhost:3000` menggunakan `npm run dev` atau `npm run start` di Windows tanpa Docker/container wajib.

### Di luar cakupan (versi awal)
- Login multi-user, registrasi akun publik, role/permission, dan sistem langganan/billing.
- Hosting cloud publik atau eksposur ke internet (dirancang khusus untuk localhost demi keamanan API key).
- Scraping otomatis dashboard web provider menggunakan cookie browser/Playwright.
- Sinkronisasi cloud database (Supabase/Postgres) dan notifikasi eksternal (Telegram/WhatsApp/Email).
- Dukungan protokol non-OpenAI secara native (misalnya Anthropic Messages API, audio, atau image generation).

## 3. Core Features
### 3.1 Proxy Gateway OpenAI-Compatible (`/proxy/:slug/v1/*`)
- **Input:** Request OpenAI-compatible dari OpenCode (`POST /proxy/:slug/v1/chat/completions`, `GET /proxy/:slug/v1/models`) dengan header dan body JSON standar.
- **Perilaku & validasi:**
  - Memeriksa keberadaan provider berdasarkan `slug`, status `is_enabled = 1`, dan ketersediaan `api_key_enc` (jika tidak valid mengembalikan `404`/`401` dalam format error JSON OpenAI).
  - Menjaga batas `max_concurrent` in-memory per provider (misalnya `5` untuk `100milionseek`, `2` untuk `coarena`); bila penuh langsung mengembalikan `429 Too Many Requests`.
  - Mendekripsi API key di server dan menyisipkan header `Authorization: Bearer <decrypted_api_key>` ke `base_url` upstream.
  - Meneruskan SSE (`stream: true`) secara pass-through dengan timeout per provider (`timeout_sec`, default `120s`, `100milionseek` `600s`).
- **Perhitungan otomatis:** Mengukur `ttft_ms` (waktu hingga chunk pertama), `duration_ms`, `tok_per_sec` (output token per detik), dan mengekstrak `prompt_tokens` / `completion_tokens` dari field `usage` (termasuk chunk SSE terakhir jika tersedia) lalu menyimpan ke `request_logs`.

### 3.2 Mesin Pemantau Kuota 3-Mode (Config-Driven)
- **`api_poll`:** Menarik saldo/limit via HTTP `GET` berdasarkan `quota_config_json` (mapping URL dan JSON path). Contoh: CoArena (`/api/v1/limits`, `/usage`, `/credits`) dan OpenRouter (`/api/v1/key`). Hasil disimpan ke `quota_snapshots`.
- **`header_track`:** Membaca sisa kuota langsung dari HTTP response header setiap request yang melewati proxy (contoh: `100milionseek` `x-quota-*`, Groq `x-ratelimit-remaining-*`) tanpa hardcoded nama header di dalam core engine.
- **`usage_local`:** Menghitung akumulasi `SUM(prompt_tokens + completion_tokens)` sejak waktu reset terakhir dari `request_logs`, membandingkannya dengan plafon manual (`manual_limit_tokens`, `manual_limit_rpd`, `manual_limit_rpm`), serta melacak frekuensi error `429`.

### 3.3 Manajemen Provider Dinamis (`/providers`)
- **Aksi CRUD:** Tambah provider baru (`+ Add Provider`), Edit konfigurasi, toggle Aktif/Nonaktif, Hapus provider (dengan konfirmasi), **Test Connection**, dan **Poll Now** (khusus mode `api_poll`).
- **Input form:** `name`, `slug`, `base_url`, `api_key`, `default_model`, `monitor_mode`, `quota_config_json`, `status_url`, `manual_limit_tokens`, `manual_limit_rpd`, `manual_limit_rpm`, `max_concurrent`, `timeout_sec`, `priority`, `ref_input_cost_per_m`, `ref_output_cost_per_m`, `is_enabled`.
- **Validasi:** Zod di client & server (`slug` lowercase kebab-case unik, `base_url` valid HTTP/HTTPS, `monitor_mode` enum, `timeout_sec` `10–900`, `quota_config_json` valid JSON). Saat Edit, jika field `api_key` dikosongkan, API key lama tidak ditimpa.
- **Perilaku UI:** Menampilkan API key ter-mask (`••••1234`), feedback latency & jumlah model pada **Test Connection**, serta tombol salin endpoint lokal (`http://localhost:3000/proxy/<slug>/v1`).

### 3.4 Dashboard Overview & Analitik (`/`)
- **Kartu agregat atas:** Total request hari ini, total token terpakai, rata-rata success rate (`%`), dan estimasi penghematan (`Saved so far $`).
- **Kartu status per provider:** Badge online/cooldown/rate-limited/nonaktif, progress bar sisa kuota, waktu reset, `TTFT`, `tok/s`, success rate, error `429` hari ini, dan jumlah request berjalan (`x / max`).
- **Grafik tren (Recharts):** Visualisasi tren pemakaian token dan error `429` per jam/hari.
- **Perilaku UI:** Tombol refresh data dan tampilan kosong (empty state) yang mengarahkan user mengisi API key atau menjalankan request pertama lewat OpenCode.

### 3.5 Riwayat & Log Request (`/logs`)
- **Perilaku UI:** Tabel paginated berisi 50 request terbaru dengan kolom waktu, provider, model, status HTTP, mode stream, token input/output, `TTFT`, `tok/s`, durasi, dan `error_code`.
- **Filter:** Dropdown filter berdasarkan provider dan status HTTP (termasuk filter cepat error `429` / non-2xx).

### 3.6 Auto-Failover Router (`/proxy/auto/v1/*`)
- **Pemilihan provider:** Memilih provider aktif (`is_enabled = 1`) yang memiliki API key, tidak sedang dalam masa cooldown, dan `running_now < max_concurrent`, diurutkan dari `priority` terkecil.
- **Mekanisme failover:** Jika upstream mengembalikan `429`, `502`, atau `503` sebelum streaming byte pertama dikirim, provider tersebut ditandai cooldown (mengikuti header `Retry-After` atau durasi default), lalu request otomatis dicoba ke provider prioritas berikutnya.

### 3.7 Fondasi Seed Data 7 Provider Awal
- Saat database SQLite pertama kali diinisialisasi, sistem menjalankan seed idempoten (`INSERT OR IGNORE` berdasarkan `slug`) tanpa API key (siap diisi lewat UI):
  1. `100milionseek` (`header_track`, model `deepseek-v4.1-flash-free`, `timeout_sec: 600`, `max_concurrent: 5`)
  2. `coarena` (`api_poll`, `max_concurrent: 2`)
  3. `openrouter` (`api_poll`)
  4. `groq` (`header_track`, model `openai/gpt-oss-120b`, `manual_limit_rpm: 10`)
  5. `google-ai-studio` (`usage_local`)
  6. `nvidia-nim` (`usage_local`, model `moonshotai/kimi-k3.1-pro`, `manual_limit_rpm: 40`)
  7. `freeai` (`usage_local`, model `auto/coding:free`)

## 4. User Flow
### A. Setup Awal & Pengisian API Key
1. User menjalankan `npm run dev` dan membuka `http://localhost:3000`.
2. Database SQLite (`data/ai-quota-hub.db`) otomatis dibuat dan terisi 7 provider default tanpa API key.
3. User membuka halaman **Providers**, memilih satu provider (misalnya `100milionseek`), memasukkan API key, lalu klik **Save** dan **Test Connection**.
4. User menyalin URL proxy lokal (misalnya `http://localhost:3000/proxy/100milionseek/v1`) ke konfigurasi `opencode.json`.

### B. Pemakaian Harian lewat OpenCode
1. OpenCode mengirim request chat/coding ke proxy lokal.
2. Proxy mengecek slot `max_concurrent`, mendekripsi API key, meneruskan request ke provider, men-stream jawaban balik ke OpenCode, dan menangkap header/usage.
3. Dashboard memperbarui sisa kuota, RPM, `TTFT`, `tok/s`, estimasi penghematan, dan grafik pemakaian berdasarkan data terbaru di SQLite.

### C. Menambah Provider Baru
1. User membuka halaman **Providers** lalu klik **+ Add Provider**.
2. User mengisi nama, `slug`, Base URL, API key, default model, dan memilih mode pemantauan (`api_poll` / `header_track` / `usage_local`) beserta konfigurasinya.
3. User klik **Save** — route `/proxy/<slug>/v1/*` langsung aktif dan kartu kuota muncul di dashboard tanpa restart server.

### D. Penanganan Limit & Auto-Failover
1. OpenCode diarahkan ke endpoint `http://localhost:3000/proxy/auto/v1`.
2. Saat provider prioritas utama mengembalikan `429` sebelum streaming dimulai, proxy mencatat error dan menetapkan waktu cooldown.
3. Request langsung dialihkan ke provider prioritas berikutnya sehingga sesi coding OpenCode tidak terputus.

## 5. Architecture
- **Gambaran sistem:** Aplikasi monolith full-stack lokal berbasis Next.js (App Router, TypeScript strict) dengan Route Handlers sebagai proxy HTTP/SSE dan API manajemen internal, terhubung langsung ke database SQLite lokal.
- **Lapisan utama:**
  - **Frontend (`src/app/`, `src/components/`):** Next.js Client/Server Components + Tailwind CSS + Recharts untuk dashboard overview, manajemen provider, dan tabel log. Semua UI hanya berkomunikasi dengan API internal (`/api/*`).
  - **Proxy Engine (`src/app/proxy/`, `src/lib/proxy-core.ts`, `src/lib/failover.ts`):** Route Handler `/proxy/[slug]/v1/[...path]` dan `/proxy/auto/v1/[...path]` dengan pelacak konkurensi in-memory, SSE pass-through parser, pengukur `TTFT`/`tok/s`, dan timeout per provider.
  - **Quota Poller & Crypto Layer (`src/lib/quota-parsers.ts`, `src/lib/crypto.ts`, `src/lib/env.ts`):** Validasi environment (`ENCRYPTION_KEY`), enkripsi/dekripsi AES-256-GCM, serta parser `header_track` dan `api_poll` berbasis JSON path.
  - **Database (`src/lib/db.ts`):** SQLite (`better-sqlite3`, mode `WAL`, `foreign_keys = ON`) disimpan di `data/ai-quota-hub.db` dengan prepared statements dan seed idempoten.
  - **Deployment:** Berjalan lokal via Node.js (`localhost:3000`) di Windows tanpa layanan cloud.
- **Alur proses proxy & pencatatan:**
  1. `OpenCode` -> `POST /proxy/:slug/v1/chat/completions`
  2. `Concurrency Guard` mengecek `running_now < max_concurrent`
  3. `Crypto Layer` mendekripsi API key dari DB
  4. `Upstream Provider` mengembalikan stream SSE / JSON
  5. `Stream Pipe` meneruskan chunk langsung ke `OpenCode` sambil membaca header kuota dan `usage` akhir
  6. `SQLite` menyimpan `request_logs` dan `quota_snapshots` (bila ada data header baru)

## 6. Database Schema

### Tabel `providers`
| Field | Tipe | Kegunaan |
| --- | --- | --- |
| `id` | INTEGER PK AUTOINCREMENT | ID internal provider |
| `slug` | TEXT UNIQUE NOT NULL | Identifier URL proxy (`/proxy/:slug/v1`) |
| `name` | TEXT NOT NULL | Nama tampilan provider |
| `base_url` | TEXT NOT NULL | Base URL OpenAI-compatible asli |
| `api_key_enc` | TEXT | API key terenkripsi AES-256-GCM |
| `api_key_hint` | TEXT | 4 karakter terakhir untuk tampilan masked |
| `default_model` | TEXT | Model default untuk test koneksi & OpenCode |
| `monitor_mode` | TEXT NOT NULL | Mode pemantauan: `api_poll`, `header_track`, atau `usage_local` |
| `quota_config_json` | TEXT | Konfigurasi endpoint, header, atau JSON path pemantau kuota |
| `status_url` | TEXT | Endpoint publik opsional (`/api/status` atau `/health`) |
| `manual_limit_tokens` | INTEGER | Plafon token manual (opsional) |
| `manual_limit_rpd` | INTEGER | Plafon request harian manual |
| `manual_limit_rpm` | INTEGER | Plafon request per menit manual |
| `max_concurrent` | INTEGER DEFAULT 5 | Batas request paralel aktif |
| `timeout_sec` | INTEGER DEFAULT 120 | Timeout koneksi upstream dalam detik |
| `priority` | INTEGER DEFAULT 100 | Urutan auto-failover (angka lebih kecil = prioritas utama) |
| `ref_input_cost_per_m` | REAL DEFAULT 0.15 | Tarif referensi token input ($/1M token) |
| `ref_output_cost_per_m` | REAL DEFAULT 0.60 | Tarif referensi token output ($/1M token) |
| `is_enabled` | INTEGER DEFAULT 1 | Status aktif (`1`) atau nonaktif (`0`) |
| `created_at` | TEXT NOT NULL | Timestamp pembuatan (ISO UTC) |
| `updated_at` | TEXT NOT NULL | Timestamp pembaruan terakhir (ISO UTC) |

### Tabel `quota_snapshots`
| Field | Tipe | Kegunaan |
| --- | --- | --- |
| `id` | INTEGER PK AUTOINCREMENT | ID snapshot |
| `provider_id` | INTEGER FK NOT NULL | Relasi ke `providers.id` (`ON DELETE CASCADE`) |
| `source` | TEXT NOT NULL | Sumber snapshot: `api_poll`, `header_track`, atau `manual_baseline` |
| `quota_limit` | INTEGER | Batas kuota dari provider |
| `quota_used` | INTEGER | Total kuota terpakai dari provider |
| `quota_remaining` | INTEGER | Sisa kuota dari provider |
| `reset_at` | TEXT | Waktu reset kuota (ISO UTC, jika tersedia) |
| `raw_json` | TEXT | Payload ringkas untuk keperluan debugging |
| `recorded_at` | TEXT NOT NULL | Timestamp pencatatan snapshot (ISO UTC) |

### Tabel `request_logs`
| Field | Tipe | Kegunaan |
| --- | --- | --- |
| `id` | INTEGER PK AUTOINCREMENT | ID log request |
| `provider_id` | INTEGER FK NOT NULL | Relasi ke `providers.id` (`ON DELETE CASCADE`) |
| `model` | TEXT | Nama model yang dipanggil |
| `endpoint` | TEXT | Path endpoint (`/chat/completions`, `/models`, dll.) |
| `status_code` | INTEGER NOT NULL | Status HTTP response dari upstream atau proxy |
| `is_stream` | INTEGER DEFAULT 0 | Penanda mode streaming (`1` = SSE, `0` = non-stream) |
| `prompt_tokens` | INTEGER DEFAULT 0 | Jumlah token input dari field `usage` |
| `completion_tokens` | INTEGER DEFAULT 0 | Jumlah token output dari field `usage` |
| `ttft_ms` | INTEGER | Time to first token dalam milidetik |
| `duration_ms` | INTEGER | Total durasi request dalam milidetik |
| `tok_per_sec` | REAL | Kecepatan output token per detik |
| `error_code` | TEXT | Kode error jika gagal (`daily_quota_exceeded`, dll.) |
| `created_at` | TEXT NOT NULL | Timestamp request (ISO UTC) |

### Catatan desain
- Aktifkan `PRAGMA journal_mode = WAL;` dan `PRAGMA foreign_keys = ON;` pada setiap koneksi database.
- Buat indeks komposit `idx_logs_provider_created` pada `request_logs(provider_id, created_at DESC)` dan `idx_snapshots_provider_recorded` pada `quota_snapshots(provider_id, recorded_at DESC)` agar query agregasi dashboard tetap cepat.
- Relasi `quota_snapshots` dan `request_logs` ke `providers` menggunakan `ON DELETE CASCADE` agar penghapusan provider tidak menyisakan orphan records.
- Sisa kuota lokal untuk mode `usage_local` dihitung dari agregasi `SUM(prompt_tokens + completion_tokens)` sejak waktu reset terakhir.
- Semua query wajib memakai prepared statements dan tidak pernah mengembalikan kolom `api_key_enc` ke frontend.

## 7. Tech Stack
Stack dipilih ringan, tanpa ketergantungan cloud, dan langsung berjalan cepat di lingkungan Windows lokal.

| Lapisan | Teknologi | Peran |
| --- | --- | --- |
| Framework | Next.js (App Router, TypeScript) | UI Dashboard, API Route Handlers, dan Proxy Gateway |
| Styling | Tailwind CSS | Antarmuka responsif, dark theme, kontras tinggi |
| Database | SQLite (`better-sqlite3`, WAL mode) | Penyimpanan lokal provider, snapshot kuota, dan log |
| Validasi | Zod | Validasi input form, env, dan kontrak API |
| Grafik | Recharts | Grafik tren pemakaian token dan error `429` |
| Enkripsi | Node.js `crypto` (AES-256-GCM) | Enkripsi/dekripsi API key di database lokal |
| Testing | Vitest | Unit test parser header, crypto, dan router failover |

### Prinsip implementasi
- Jangan mengganti SQLite (`better-sqlite3`) dengan ORM berat atau database eksternal pada versi awal.
- Jangan men-hardcode URL provider, API key, atau nama header di dalam `proxy-core.ts`; semua wajib dibaca dari database/`quota_config_json`.
- Seluruh enkripsi/dekripsi API key dan pemanggilan upstream hanya dijalankan di server (`src/lib/` dan `src/app/` Route Handlers).
- Seed 7 provider awal dijalankan secara idempoten (`INSERT OR IGNORE` berdasarkan `slug`).
- Pisahkan dengan tegas kontrak API internal (`/api/*`) dan route proxy OpenAI-compatible (`/proxy/*`).
