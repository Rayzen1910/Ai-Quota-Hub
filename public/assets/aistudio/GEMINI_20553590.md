# GEMINI.md - AI Quota Hub

## Project Overview
AI Quota Hub is a local Next.js dashboard and OpenAI-compatible proxy gateway for OpenCode. It monitors free/low-cost LLM API limits across 7 seeded providers and lets users add new providers dynamically from the UI.

## Tech Stack & Environment
- Framework: Next.js (App Router, TypeScript strict mode)
- Styling: Tailwind CSS (dark-mode first, mobile-responsive)
- Database: SQLite via `better-sqlite3` (`WAL` mode, stored in `data/ai-quota-hub.db`)
- Validation: Zod
- Charts: Recharts
- Testing: Vitest
- Runtime: Localhost Windows environment (`http://localhost:3000`)

## Architecture & Directory Structure
- `src/app/page.tsx`: Dashboard overview (cards + charts)
- `src/app/providers/page.tsx`: Dynamic provider CRUD and connection testing
- `src/app/logs/page.tsx`: Paginated request logs and 429 error filter
- `src/app/api/*`: Internal management APIs (never expose plaintext API keys)
- `src/app/proxy/[slug]/v1/[...path]/route.ts`: Single-provider OpenAI-compatible proxy
- `src/app/proxy/auto/v1/[...path]/route.ts`: Priority-based auto-failover proxy
- `src/lib/*`: Shared server logic (`db.ts`, `crypto.ts`, `quota-parsers.ts`, `proxy-core.ts`, `failover.ts`, `validators.ts`)

## Coding & UI Standards
- Keep UI clean, crisp, and scannable with high contrast and clear quota progress bars.
- Never use `any`; validate all API payloads with Zod.
- Keep provider monitoring strictly config-driven using 3 modes: `api_poll`, `header_track`, and `usage_local`.
- Pipe SSE streams directly without full-body buffering; respect per-provider `timeout_sec` (up to 600s for 100milionseek) and `max_concurrent`.
- Use prepared statements for all SQLite queries.

## Workflow & Token Efficiency
- Work on one atomic task from `docs/ROADMAP.md` per chat session.
- Read only the docs and target files needed for the active task; avoid full-repo scans.
- Make minimal, focused edits and keep files cohesive.
- After edits, run `npx tsc --noEmit`, `npm test`, and `npm run build` (max 2 auto-fix attempts) before finishing.

## Strict Guardrails
- DO encrypt API keys with AES-256-GCM using `ENCRYPTION_KEY` from `.env.local` and return only masked hints to the client.
- DO keep `.env.local` and `data/*.db` in `.gitignore`.
- DO NOT hardcode provider URLs, keys, or header names inside `proxy-core.ts`.
- DO NOT modify the SQLite schema or remove seeded providers without explicit approval.
- DO NOT add cloud auth, external databases, or Playwright scraping unless requested.
