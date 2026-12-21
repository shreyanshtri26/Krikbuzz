# Krikbuzz Live

A real-time cricket match centre featuring a live scoreboard, ball-by-ball commentary feed, wagon wheel, over predictions, leaderboard, moderated fan chat, and grounded "Ask the Match" Q&A. Every ball commits inside a Postgres transaction, fans out in under a second over WebSockets, and replays seamlessly on reconnect without gaps or duplicates.

Design and architecture details (HLD, LLD, ER diagrams, ACID properties, fault tolerance, caching, scaling, and trade-offs) live in **[ARCHITECTURE.md](./ARCHITECTURE.md)**.

![Krikbuzz Live Home Page](./docs/screenshots/home.png)

### Match Centre v2 Highlights
- **3D Delivery Replay (Wagon Wheel):** Lazy-loaded Three.js daylight stadium with mowed turf stripes, 22-yard pitch strip, animated stumps/bails on wickets, perimeter boards, drag-to-orbit camera presets (`Side`, `Bowler`, `Overhead`), broadcast chyron, selectable Last 6 strip, and explicit `Illustrative Path` labeling. Gracefully falls back to 2D Map if WebGL is unavailable.
- **Format-Aware Match Graphs:** T20 and ODI matches render dual-innings cumulative **Worm** line charts (with an optional **Manhattan** per-over bar toggle). Test matches render a distinct **Combo Bar + Line** chart pairing per-over runs bars with a Pitch Green cumulative run-rate line and a translucent `TEA BREAK` band.
- **Broadcast Layout & Flags:** Crisp inline SVG `TeamFlag` emblems for all 10 teams, 3-column `BroadcastBanner`, sticky `SectionNavTabs`, `MilestoneToast` alerts (respecting `prefers-reduced-motion`), keyboard shortcuts (`Left`/`Right` match switch, `W` Wagon Wheel, `A` KrikStat AI), and **Fan Zone** chat with quick reaction chips.
- **100k-Fan Scale Safeguards:** Single-flight coalesced WebSocket replay with L1 TTL cache, chunked 1,000-socket room broadcasts, per-user `Ask` quota (`10 / 60s`) with `(matchId, seq, normalizedQuestion)` caching, room-level chat flood cap (`30 msgs / 2s`), SHA-256 moderation verdict caching, opt-in Redis sharded pub/sub (`REDIS_SHARDED_PUBSUB=true`), `GET /api/metrics`, and a `pgbouncer` Docker Compose profile.

---

## Live Deployments

| Layer | Host | URL |
|---|---|---|
| Frontend (`apps/web`) | Vercel (auto-connected to GitHub) | https://krikbuzz.vercel.app |
| Backend API (`apps/server`) | Neon Functions (`nodejs24`, `aws-ap-southeast-1`) | https://br-blue-term-birm2w7l-krikbuzz.compute.c-5.ap-southeast-1.aws.neon.tech |
| WebSocket Feed | Neon Functions (`upgradeWebSocket`) | `wss://br-blue-term-birm2w7l-krikbuzz.compute.c-5.ap-southeast-1.aws.neon.tech/ws` |
| Database | Neon Lakebase Postgres 18 | Managed (`cold-sea-11845503`) |

---

## Architecture at a Glance

```mermaid
flowchart LR
  W[React PWA - Beige & Orange UI] -- HTTPS REST --> N[Neon Functions / Node API]
  W -- WSS /ws --> N
  N --> PG[(Postgres 16/18)]
  N <--> RD[(Redis 7 pub/sub, streams, cache)]
  N --> LLM[[Groq primary / Gemini fallback]]
  SIM[Ball simulator] --> PG
  SIM --> RD
  RD --> AI[AI commentary & summary]
  RD --> SC[Over scorer] --> PG
  RD --> PU[Web Push worker]
```

**Dual Deployment Topology**
- **Cloud (Vercel + Neon):** `apps/web` runs on Vercel; `apps/server/src/neon-entry.ts` runs as a Neon Function (Hono + `@neon/functions` `upgradeWebSocket` + `attachDatabasePool`) with cross-isolate Postgres polling and 25 s keepalive pings.
- **Self-Hosted / Multi-Hub (Docker Compose):** `docker-compose.yml` runs `postgres`, `redis`, two stateless API/WS hubs (`api1`, `api2`) behind sticky-free Nginx, a separate `worker` process, and `web`.

**Stack:** React 18 + Vite + Tailwind CSS (PWA) | Node 22/24 + Express / Hono | `ws` + `@neon/functions` | Postgres 16/18 | Redis 7 | Groq (`openai/gpt-oss-20b`) + Gemini (`gemini-flash-lite-latest`) | Vitest + Supertest | Docker Compose

---

## Design System (Beige & Orange)

| Token | Hex | Purpose |
|---|---|---|
| Primary Canvas | `#F7F3EB` | Sunlit Parchment Beige base canvas |
| Card / Surface | `#EBE3D5` | Warm Sand scorecards, ticker, navigation |
| Alternating Row | `#EFE9DD` | Batting/bowling table striping |
| Subtle Border | `#D6CBB9` | Muted Sandstone outlines and dividers |
| Brand Accent | `#E05A2B` | Terracotta Boundary Orange CTAs, tabs, 4s/6s/W/50/100 highlights |
| Hover Accent | `#C2481D` | Deep Burnt Orange interactive hover state |
| Pitch Green | `#2E6F40` | Reserved strictly for LIVE pulse badges, win probability bar, and wagon wheel |
| Primary Text | `#1C1E21` | Pavilion Charcoal headlines, team names, scores |
| Muted Text | `#6B635B` | Willow Taupe overs, strike rates, venues, timestamps |

Custom assets:
- Hero backdrop: `apps/web/public/images/hero-stadium.jpg` (16:9 minimalist sunlit stadium illustration leaving the left/center low-contrast for crisp charcoal typography)
- Brand logo & tab favicon: `apps/web/src/components/KrikbuzzLogo.tsx` and `apps/web/public/favicon.svg` (Pavilion Charcoal outline, Terracotta-to-Burnt-Orange gradient, warm parchment specular highlights)

---

## Repository Layout

```text
krikbuzz/
|-- apps/
|   |-- server/
|   |   |-- src/
|   |   |   |-- http/         routes/*, middleware/* (auth, role, validate, rateLimit, errors)
|   |   |   |-- ws/           hub.ts (rooms, subscribe-buffer-replay, backpressure)
|   |   |   |-- domain/       scoreboard, predictions, overs, ask-validator (pure, unit tested)
|   |   |   |-- infra/        db/tx, repos/*, bus, cache, queue, llm/*, lock
|   |   |   |-- workers/      simulator, commentary, overScorer, summary, push
|   |   |   |-- scripts/      migrate.ts, seed.ts, cleanupTestData.ts
|   |   |   |-- main.ts       multi-process entrypoint (ROLE=api|worker|all)
|   |   |   `-- neon-entry.ts Neon Functions entrypoint (Hono + WSS upgrade)
|   |   |-- migrations/       001_init.sql
|   |   `-- test/             unit/*, contract/*, integration/live.ts, load/ws-50-clients.ts
|   `-- web/
|       |-- public/           favicon.svg, manifest.webmanifest, sw.js, images/hero-stadium.jpg
|       |-- src/              components/*, hooks/useMatchSocket, hooks/useApi, hooks/useAuth
|       `-- vercel.json       Vercel SPA rewrite and SW cache headers
|-- nginx/                    sticky-free reverse proxy config for 2 WS hubs
|-- docker-compose.yml        postgres, redis, api1, api2, worker, nginx, web
|-- .env.example
|-- ARCHITECTURE.md
`-- README.md
```

---

## Local Setup

### Prerequisites
- Node.js 22+
- Docker Desktop (for local Postgres and Redis)
- Optional: Groq and/or Gemini API key (without keys, the app runs cleanly on grounded SQL tool templates and deterministic commentary)

### 1. Environment Configuration
```bash
cp .env.example .env
```
Key variables in `.env`:
- `JWT_SECRET` — long random string for HS256 JWT signing
- `DATABASE_URL` — Postgres connection string (`postgres://krikbuzz:krikbuzz@localhost:5433/krikbuzz` when using non-conflicting local port `5433`)
- `REDIS_URL` — Redis URL (leave empty to activate in-memory pub/sub and rate-limiter fallback)
- `GROQ_API_KEY` — primary LLM key (`LLM_MODEL=openai/gpt-oss-20b`)
- `GEMINI_API_KEY` — automatic failover LLM key (`GEMINI_MODEL=gemini-flash-lite-latest`)
- `LLM_API_KEY` — optional single-provider override (not required when `GROQ_API_KEY` or `GEMINI_API_KEY` is set)
- `POSTGRES_HOST_PORT` / `REDIS_HOST_PORT` / `API_HOST_PORT` / `WEB_HOST_PORT` — optional host-port overrides

### 2. Run Locally (Hot Reload)
```bash
docker compose up -d postgres redis
npm install
npm run db:migrate && npm run db:seed
npm run dev
# Web UI: http://localhost:5173
# API:    http://localhost:8080/api/health (or PORT from .env)
```

### 3. Run Full Multi-Hub Stack (Docker)
```bash
docker compose up --build
```

---

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Run server (`ROLE=all`) and web dev server with hot reload |
| `npm run build` | TypeScript compile server and Vite production build web |
| `npm test` | Run Vitest unit and stateless API contract tests |
| `npm run test:load` | Connect 50 WebSocket clients and assert p99 fan-out spread under 1 s |
| `npm --workspace apps/server run test:integration` | Run live API, RBAC, prediction `409`, chat `422`/`429`, Ask AI, and WS replay checks |
| `npm run db:migrate` | Apply SQL migrations from `apps/server/migrations/` |
| `npm run db:seed` | Seed accounts, 4 matches across T20/ODI/TEST, full ball logs, leaderboards, and chat |
| `npm --workspace apps/server run db:cleanup` | Remove synthetic test chat messages and temporary integration-test users |
| `npm run start:api` / `npm run start:worker` | Production entrypoints (`ROLE=api` / `ROLE=worker`) |

---

## Seeded Test Accounts

| Role | Email | Password |
|---|---|---|
| Admin | `admin@krikbuzz.dev` (overridable via `SEED_ADMIN_EMAIL`) | `Admin@12345` |
| Fan | `fan@krikbuzz.dev` (overridable via `SEED_FAN_EMAIL`) | `Fan@12345` |

Signup (`POST /api/auth/signup`) always creates a `fan`. Admin role is re-read from Postgres on admin routes. If `SEED_ADMIN_EMAIL` and `SEED_FAN_EMAIL` match, the seed script preserves `fan@krikbuzz.dev` to avoid colliding on the `UNIQUE(email)` constraint.

## Seeded Matches

| ID | Match | Format | Status |
|---|---|---|---|
| `demo` | India vs Australia | T20 | live (full event-sourced ball log, commentary, overs, leaderboard, chat) |
| `eng-sa-odi` | England vs South Africa | ODI | live (full event-sourced ball log, commentary, overs, leaderboard, chat) |
| `nz-pak-test` | New Zealand vs Pakistan | TEST | live (full event-sourced ball log, commentary, overs, leaderboard, chat) |
| `wi-sl-t20` | West Indies vs Sri Lanka | T20 | scheduled (pre-match fixture) |

---

## API Contract

| Method | Path | Auth | Response |
|---|---|---|---|
| GET | `/api/health` | none | `{ "status": "ok" }` |
| GET | `/api/health/deep` | none | `{ status, checks: { postgres, redis/runtime, llmCircuit } }` |
| POST | `/api/auth/signup` `{email,password,name}` | none | `201` `{ token, user }` |
| POST | `/api/auth/login` `{email,password}` | none | `200` `{ token, user }` |
| GET | `/api/auth/me` | bearer | `200` `{ user }` |
| GET | `/api/matches` | none | `[ { id, teams, format, series, venue, totalOvers, status, score, nextSeq } ]` |
| GET | `/api/matches/:id/balls?since=<seq>` | none | `{ "balls": [...] }` where `seq > since`, ascending |
| GET | `/api/matches/:id/scorecard` | none | Full batting, bowling, wickets, innings summaries, and prediction window |
| WS | `/ws?matchId=<id>&since=<seq>` | optional | Missed balls in order, then live `{ "type":"ball", "seq":n, ... }` |
| POST | `/api/matches/:id/predictions` `{innings, over, bucket}` | fan | `201`, `409 over_locked`, `409 already_predicted` |
| GET | `/api/matches/:id/predictions/me` | bearer | User picks and recent over results |
| GET | `/api/matches/:id/leaderboard` | none | `{ entries: [{ user, points }] }` |
| GET | `/api/matches/:id/chat` | none | Recent 50 moderated chat messages |
| POST | `/api/matches/:id/chat` `{text}` | fan | `201`, `429` rate limit (5 per 10 s), `422` moderation blocked |
| POST | `/api/matches/:id/ask` `{question}` | fan | `{ answer, sources, refused }` |
| POST | `/api/matches/:id/simulate` | admin | `202`, `403` for fans |
| GET | `/api/push/public-key` | none | `{ publicKey }` |
| POST | `/api/push/subscribe` | bearer | `201` `{ subscribed: true }` |

Prediction buckets: `"0-5"`, `"6-10"`, `"11+"`. Scoring awards 10 points for an exact bucket match, 3 points for an adjacent bucket, and 0 otherwise.

**Ask the Match fixed tool names:** `get_scoreboard`, `get_batting_stats`, `get_bowling_stats`, `get_top_scorer`, `get_over_summary`, `get_recent_balls`, `get_wickets`.

---

## Core Design Walkthrough

**How does a reconnecting fan avoid missing a ball?**
Every ball receives a gap-free integer `seq` per match enforced by `UNIQUE(match_id, seq)` under a `FOR UPDATE` row lock on `matches`. The client tracks `lastSeq` and reconnects to `/ws?matchId=<id>&since=<lastSeq>`. The Node hub subscribes to the room first and buffers live events, replays `seq > since` from the Redis ZSET (falling back to Postgres), flushes the buffer dropping `seq <= lastReplayed`, and switches to live mode. On the client, any detected gap triggers `GET /api/matches/:id/balls?since=<lastSeq>`.

**How is AI output kept grounded?**
Ask the Match executes only the 7 fixed SQL tools. Temperature is `0`, tool calls are capped, and a post-generation regex numeric validator extracts every number in the reply and verifies it appears in the concatenated tool outputs. Any hallucinated number or out-of-scope prompt is replaced with `"I can't answer that from this match's data."`. Commentary receives only the single ball JSON plus current score and falls back to deterministic templates on validation failure or provider outage.

**How does LLM failover work?**
`apps/server/src/infra/llm/index.ts` reads `GROQ_API_KEY` (`openai/gpt-oss-20b`) as primary and fails over automatically to `GEMINI_API_KEY` (`gemini-flash-lite-latest`), protected by a 30 s circuit breaker after 5 consecutive failures. Each blocking Redis Stream consumer (`XREADGROUP BLOCK 2000`) uses a dedicated duplicated Redis connection so pub/sub, caching, and rate limiting are never blocked.

**What breaks first at 100,000 fans?**
The reconnect storm: simultaneous `since` queries saturate Postgres. Mitigations include Redis ZSET replay, single-flight coalescing per node, jittered client backoff, and PgBouncer. Per-node socket fan-out CPU follows next (mitigated by serializing once per room and scaling hub replicas). See [ARCHITECTURE.md](./ARCHITECTURE.md) section 9.2.

---

## Feature Status

Legend: [DONE] complete | [PARTIAL] partial | [PLANNED] planned

| ID | Feature | Status | Notes |
|---|---|---|---|
| M1 | Auth and roles (fan/admin, server-enforced) | [DONE] | JWT HS256, bcrypt cost 12, DB role re-check on admin routes |
| M2 | Sequenced ball log and scoreboard math | [DONE] | `domain/scoreboard.applyBall` pure reducer + unit tests |
| M3 | WS fan-out < 1 s and ordered reconnect replay | [DONE] | Subscribe, buffer, replay, flush with dedup |
| M4 | Predictions lock, uniqueness, scoring, leaderboard | [DONE] | `UNIQUE` constraint, `FOR SHARE` lock, idempotent scorer |
| M5 | Realtime chat with 5/10 s limit and moderation | [DONE] | Sliding window (Redis + in-memory), blocklist + LLM (`422`) |
| M6a | Non-blocking AI ball commentary | [DONE] | Stream worker with numeric check and template fallback |
| M6b | Grounded Ask the Match Q&A | [DONE] | 7 fixed SQL tools, Groq/Gemini failover, numeric validator |
| M7 | Responsive UI, states, accessibility | [DONE] | Beige & Orange design system, `aria-live` scoreboard, keyboard focus |
| G1 | Two WS hub instances behind Nginx | [DONE] | `docker-compose.yml` (`api1`, `api2`, `nginx`) |
| G2 | AI innings summary (3 highlights) | [DONE] | `summaryWorker` over `stream:innings_end` |
| B1 | Web Push wicket notifications | [DONE] | VAPID setup, `pushWorker`, dead-endpoint cleanup (`410`) |
| B2 | Offline PWA scorecard | [DONE] | `public/sw.js` stale-while-revalidate caching + manifest |
| B3 | Voice Ask the Match | [DONE] | Web Speech API (`SpeechRecognition`) with text fallback |

---

## Verified Test Results

- `npm run build`: passed cleanly (`@krikbuzz/server` `tsc` and `@krikbuzz/web` `tsc -b && vite build`).
- `npm test`: **3 test files passed, 19/19 tests passed** (`domain`, `rateLimit`, stateless `api` contract).
- `test:integration` (Local Postgres + Redis): **all 10 checks passed** (health, deep health, auth login, fan `403`, signup, prediction `201`/`409`, chat `422`/`429`, Ask SQL + refusal, admin `202`, WS `since` replay).
- `test:integration` (Neon Functions + Lakebase Postgres): **all 10 checks passed** including WSS replay (`seq 6..25`).
- `npm run test:load` (local Node `ws`): **50 WS clients, 52 full-fanout balls, p99 spread = 181 ms, 0 errors**.
- `npm run test:load` (live Neon Functions WSS): **50 WS clients, 4 live auto-ticked balls, p99 spread = 214 ms, 0 errors**.
- Playwright E2E (`apps/server/test/e2e/verify-ui.mjs`): **passed on both `http://localhost:5173` and `https://krikbuzz.vercel.app`** — title, `/favicon.svg`, enhanced header logo, hero illustration, format filters, all 7 matches (`2 T20`, `2 TEST` w/ `TEA BREAK`, `3 ODI`), innings tabs with 0 duplicate batters, `KrikStat AI` + info toggle, `OPEN` predictions, scroll clearance, Wagon Wheel popup & zoom (`125%`), 360px mobile overflow `false`, 0 console errors, 0 failed requests.
- Live Groq (`openai/gpt-oss-20b`) and Gemini (`gemini-flash-lite-latest`): both verified `200 OK` and serving grounded Ask the Match responses on local and Neon.

---

## Git Workflow

Development follows small feature commits on `dev`, merged into `main` every 5 commits (`git merge --no-ff dev`).

---

## AI Usage Log

### In the Product

| Feature | Model / Provider | Input | Guardrail |
|---|---|---|---|
| Ball commentary | Groq `openai/gpt-oss-20b` (Gemini `gemini-flash-lite-latest` fallback) | Single ball JSON + current score | Numeric validator, template fallback, async |
| Ask the Match | Same | User question + 7 fixed SQL tool outputs | Temp 0, numeric validator, strict refusal |
| Chat moderation | Same | Chat text | Blocklist pre-filter, 2.5 s timeout, `422` on flag |
| Innings summary | Same | Tool-derived innings stats | JSON array schema, numeric validator |

### In Development

| Date | Tool | Used For |
|---|---|---|
| 2026-12-21 | Claude Code | Drafted initial `README.md`, `ARCHITECTURE.md`, and `.env.example` |
| 2026-12-21 | Antigravity | Full-stack implementation, Beige & Orange UI + hero illustration + logo, Neon Functions + Vercel deployment, live Redis/LLM bug fixes, multi-match seeding, tests, and documentation |
