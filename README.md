# Krikbuzz Live

A real-time cricket match centre featuring a live scoreboard, 3D Wagon Wheel delivery replay, format-aware live momentum graphs, dual-language ball-by-ball commentary, over predictions, leaderboard, moderated Fan Zone chat, and grounded KrikStat AI Q&A. Every ball commits inside a Postgres transaction, fans out in under a second over WebSockets, and replays seamlessly on reconnect without gaps or duplicates.

Design and architecture details (HLD, LLD, ER diagrams, ACID properties, fault tolerance, caching, scaling, and trade-offs) live in **[ARCHITECTURE.md](./ARCHITECTURE.md)**.

![Krikbuzz Live Home Page](./docs/screenshots/home.png)

---

## Live Deployments

| Layer | Host | URL |
|---|---|---|
| Frontend (`apps/web`) | Vercel (auto-deploys on push to `main`) | https://krikbuzz.vercel.app |
| Backend API (`apps/server`) | Neon Functions (`nodejs24`, `aws-ap-southeast-1`) | https://br-blue-term-birm2w7l-krikbuzz.compute.c-5.ap-southeast-1.aws.neon.tech |
| WebSocket Feed | Neon Functions (`upgradeWebSocket`) | `wss://br-blue-term-birm2w7l-krikbuzz.compute.c-5.ap-southeast-1.aws.neon.tech/ws` |
| Database | Neon Lakebase Postgres 18 | Managed (`cold-sea-11845503`) |

---

## Features

### Real-Time Match Engine & 14 Distinct Nations
- **Always-Live Multi-Format Centre:** 7 concurrent matches across **14 completely distinct international teams** (2 T20, 2 TEST including a live `TEA BREAK` state, and 3 ODI) with zero overlapping teams or players across fixtures.
- **Official Country Flags:** Tree-shaken 4:3 `flag-icons` SVGs for international squads plus a custom West Indies maroon-and-gold crest rendered in the ticker, hero, scoreboard, match graphs, and fixtures grid.
- **Gap-Free Sequencing & Replay:** Every delivery receives a monotonic integer `seq` per match inside a Postgres `FOR UPDATE` transaction and replays cleanly over WebSockets and REST (`?since=<seq>`) on reconnect.

### 3D Wagon Wheel & Broadcast Replay
- **3D-Default Three.js Stadium:** Lazy-loaded WebGL arena with mowed turf stripes, 22-yard pitch strip, animated stumps and flying bails on wickets, perimeter boards (`KRIKBUZZ LIVE`), and graceful fallback to `2D Map` if WebGL is unavailable.
- **ESPNcricinfo Shot Color Convention:** Thick 3D `THREE.TubeGeometry` shot arcs coded as `6` Red (`#DC2626`), `4` White (`#FFFFFF`), `3` Orange (`#EA580C`), `2` Brown (`#7C3F1C`), `1` Purple (`#7C3AED`), and `0` omitted.
- **4 Analytical Lenses:** `Live`, `Players`, `Pitch Map` (smooth Gaussian density heatmap with ground-painted `SHORT / GOOD / FULL / YORKER` decals and a `Low - High` legend), and `Compare`.
- **TV Broadcast Orientation & Controls:** `Overhead`, `Bowler`, and `Side` camera presets (`Overhead` aligns `OFF-SIDE` on the left and `LEG-SIDE` on the right), optional 8-wedge Zone % ring, `Play Innings` scrubber, `0.5x | 1x | 1.25x | 1.5x | 1.75x | 2x` speed selector, dismissible broadcast chyron with `Show call` restore pill, `Share PNG` card export, and a true full-screen modal.

![3D Wagon Wheel Replay](./docs/screenshots/wagon-wheel-3d.png)

### Format-Aware Live Match Graphs
- **Tabbed Line & Bar Graphs (Line Default):** Never merged into one chart — clean **`Line | Bar`** tabs default to **`Line`** (cumulative **Runs** vs **Overs**) and switch cleanly to **`Bar`** (per-over **Runs** vs **Overs**) across T20, ODI, and TEST matches.
- **Live Ball-by-Ball Updates:** Graphs start at `(0, 0)` and advance immediately on every delivery using fractional overs (`(over - 1) + legalBalls / 6`), with pulsing endpoint markers and dashed outlines on active in-progress over bars so updates never wait for an over or innings to finish.
- **Explicit Axes & Dual-Innings Comparison:** Clear **`Runs`** Y-axis and **`Overs`** X-axis on both tabs. Client socket buffering keeps up to 800 deliveries so both innings stay intact for comparison across T20, ODI, and TEST (with a shaded `TEA BREAK` band on paused Test sessions).
- **Interactive Wicket Markers:** Terracotta cricket-ball `W` markers with floating hover tooltips detailing the exact dismissal (`batter`, `over.ball`, `dismissal`, and `run rate`).

![Match Momentum Line Graph](./docs/screenshots/graphs-scorecard.png)

![Manhattan Bar Graph](./docs/screenshots/graphs-bar.png)

### Two-Tab Commentary (English & Hindi)
- **Dual Commentary Booths:** Clean two-tab switcher defaulting to **English** (`Ravi Shastri & Harsha Bhogle`) alongside **Hindi** (`Vivek Razdan & Navjot Sidhu`).
- **Live Synced With 3D Replay:** Switching commentary language updates both the ball-by-ball feed and the 3D Wagon Wheel broadcast chyron in real time.

![Two-Tab Ball-by-Ball Commentary and Fixtures](./docs/screenshots/commentary-fanzone.png)

### Cricbuzz-Style Scorecard & Partnership Strip
- **Live Batting, Bowling & Fall of Wickets:** Alternating Parchment/Sand rows highlighting milestones (`50`, `100`, `4s`, `6s`) in Terracotta Orange with duplicate-free nation-specific squads.
- **Partnership & Recent Balls Strip:** Broadcast banner and scorecard header display `Current Partnership | RR | Batter Share Bar | Last Wkt`, plus crisp `|` over dividers on `RECENT` and `LAST 6` ball strips.

### Over Predictions & Live Leaderboard
- **Pre-Over Prediction Engine:** Fans predict the runs bucket (`0-5`, `6-10`, `11+`) before each over locks on its first legal ball (`UNIQUE` per fan per over, `10 pts` exact, `3 pts` adjacent).
- **Verdict Feedback & Streak Stats:** Personal stats strip (`Pts / Won / Close / Streak`), dismissible `YOU WON! +10` / `SO CLOSE! +3` / `MISSED 0` verdict banners, and pick-vs-actual history synced with the live leaderboard.

### Fan Zone (Moderated Live Chat)
- **Stadium Lounge UI:** Avatar initials, `Live` badge, quick reaction chips, and a blurred/locked composer and Send button overlay for guests until signed in.
- **Safety & Rate Limits:** Sliding-window `5 messages / 10s` per-user limit, room-level flood cap (`30 msgs / 2s`), blocklist pre-filter, and async LLM moderation returning `HTTP 422` on abusive text.

![Fall of Wickets, AI Innings Highlights, and Fan Zone](./docs/screenshots/sidebar-engage.png)

### KrikStat AI (Ask the Match)
- **Grounded SQL Q&A:** Answers match questions strictly from 7 fixed SQL tools at temperature `0` with regex numeric validation (including `overBall` strings like `5.4`). Refuses out-of-scope prompts with `"I can't answer that from this match's data."`.
- **Rich Sample Queries:** 8 one-click starter questions covering top scorer, current score, wickets fallen, over summaries, top-3 highest economy bowlers, best strike rate, most sixes, and last 6 balls, with typo-tolerant intent routing.
- **Resilient LLM Failover & Voice:** Groq (`openai/gpt-oss-20b`) primary with automatic Gemini (`gemini-flash-lite-latest`) fallback, 30 s circuit breaker, deterministic template backup, and Web Speech API voice input.
- **AI Innings Highlights:** Generates 3 grounded bullet highlights automatically when an innings concludes.

### Design System, PWA & Alerts
- **Sunlit Parchment & Terracotta Gradient UI:** Warm gradient CSS variables applied across the navbar, ticker, section tabs, hero overlay, cards, CTAs, progress bars, and footer, paired with a custom `KrikbuzzLogo`, favicon, and 16:9 stadium hero artwork.
- **Responsive Mobile-First PWA:** Offline-capable service worker (`stale-while-revalidate`), `manifest.webmanifest`, keyboard shortcuts (`Left`/`Right` match cycle, `W` Wagon Wheel, `A` KrikStat AI), `aria-live` score announcements, `prefers-reduced-motion` support, and Web Push wicket notifications with VAPID management.

### 100k-Fan Scale Safeguards
- **Single-Flight Replay & L1 Cache:** Coalesces concurrent reconnect replays per `(matchId, since)` with an 800 ms L1 TTL cache before hitting Redis or Postgres.
- **Chunked Socket Fan-Out:** Serializes each frame once per room and yields via `setImmediate` every 1,000 sockets so the event loop stays responsive.
- **Quota, Cache & Observability:** Per-user Ask quota (`10 / 60s`), 30 s `(matchId, seq, normalizedQuestion)` Ask answer cache, 5-minute SHA-256 chat moderation cache, opt-in Redis sharded pub/sub (`REDIS_SHARDED_PUBSUB=true`), `GET /api/metrics` (event loop delay, active sockets, cache hit rates), and a `pgbouncer` Docker Compose `--profile scale` configuration.

---

## Architecture at a Glance

```mermaid
flowchart LR
  W[React PWA - Gradient Beige & Orange UI] -- HTTPS REST --> N[Neon Functions / Node API]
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
- **Cloud (Vercel + Neon):** `apps/web` runs on Vercel; `apps/server/src/neon-entry.ts` runs as a Neon Function (Hono + `@neon/functions` `upgradeWebSocket` + `attachDatabasePool`) with cross-isolate Postgres polling, an 800-ball room cache, and 25 s keepalive pings.
- **Self-Hosted / Multi-Hub (Docker Compose):** `docker-compose.yml` runs `postgres`, `redis`, two stateless API/WS hubs (`api1`, `api2`) behind sticky-free Nginx, a separate `worker` process, `web`, and optional `pgbouncer` (`--profile scale`).

**Stack:** React 18 + Vite + Tailwind CSS + Three.js + `flag-icons` | Node 22/24 + Express / Hono | `ws` + `@neon/functions` | Postgres 16/18 | Redis 7 | Groq (`openai/gpt-oss-20b`) + Gemini (`gemini-flash-lite-latest`) | Vitest + Supertest + Playwright | Docker Compose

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
| Pitch Green | `#2E6F40` | LIVE pulse badges, win probability bar, active over bar outline, and live indicators |
| Primary Text | `#1C1E21` | Pavilion Charcoal headlines, team names, scores |
| Muted Text | `#6B635B` | Willow Taupe overs, strike rates, venues, timestamps |

Custom assets:
- Hero backdrop: `apps/web/public/images/hero-stadium.jpg` (16:9 minimalist sunlit stadium illustration leaving left/center low-contrast for crisp charcoal typography)
- Brand logo & tab favicon: `apps/web/src/components/KrikbuzzLogo.tsx` and `apps/web/public/favicon.svg`

---

## Repository Layout

```text
krikbuzz/
|-- apps/
|   |-- server/
|   |   |-- src/
|   |   |   |-- http/         routes/* (incl. health, metrics), middleware/* (auth, role, validate, rateLimit, errors)
|   |   |   |-- ws/           hub.ts (rooms, subscribe-buffer-replay, single-flight, chunked fan-out)
|   |   |   |-- domain/       scoreboard, predictions, overs, ask-validator (pure, unit tested)
|   |   |   |-- infra/        db/tx, repos/*, bus, cache, metrics, queue, llm/*, lock
|   |   |   |-- workers/      simulator, commentary, overScorer, summary, push
|   |   |   |-- scripts/      migrate.ts, seed.ts (--force-reset), cleanupTestData.ts
|   |   |   |-- main.ts       multi-process entrypoint (ROLE=api|worker|all)
|   |   |   `-- neon-entry.ts Neon Functions entrypoint (Hono + WSS upgrade)
|   |   |-- migrations/       001_init.sql
|   |   `-- test/             unit/*, contract/*, integration/live.ts, load/ws-50-clients.ts, e2e/verify-ui.mjs
|   `-- web/
|       |-- public/           favicon.svg, manifest.webmanifest, sw.js, images/hero-stadium.jpg
|       |-- src/
|       |   |-- components/   MatchCharts, WagonWheel, WagonWheel3D, BallFeed, ChatPanel, PredictionPanel, AskMatch, TeamFlag, ...
|       |   |-- utils/        chartData, trajectory, wagonAnalytics, commentaryStyles, hindiCommentary, shareShotCard
|       |   `-- hooks/        useMatchSocket (800-ball buffer), useApi, useAuth
|       `-- vercel.json       Vercel SPA rewrite and SW cache headers
|-- docs/screenshots/         home.png, wagon-wheel-3d.png, graphs-scorecard.png, commentary-fanzone.png, sidebar-engage.png
|-- nginx/                    sticky-free reverse proxy config for 2 WS hubs
|-- docker-compose.yml        postgres, redis, api1, api2, worker, nginx, web, optional pgbouncer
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
- `DATABASE_URL` — Postgres connection string (e.g. `postgres://krikbuzz:krikbuzz@localhost:5433/krikbuzz` when using host port `5433`)
- `REDIS_URL` — Redis URL (leave empty to activate in-memory pub/sub and rate-limiter fallback)
- `REDIS_SHARDED_PUBSUB` — optional (`true` enables Redis 7 `SPUBLISH`/`SSUBSCRIBE`)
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
# API:    http://localhost:8081/api/health (or PORT from .env)
```

### 3. Run Full Multi-Hub Stack (Docker)
```bash
docker compose up --build
# Optional PgBouncer pooler for scale testing:
docker compose --profile scale up -d pgbouncer
```

---

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Run server (`ROLE=all`) and web dev server with hot reload |
| `npm run dev:server` / `npm run dev:web` | Start server or Vite frontend independently |
| `npm run build` | TypeScript compile server and Vite production build web |
| `npm test` | Run Vitest unit and stateless API contract tests |
| `npm run test:load` | Connect 50 WebSocket clients and assert p99 fan-out spread under 1 s |
| `npm --workspace apps/server run test:integration` | Run live API, RBAC, prediction `409`, chat `422`/`429`, Ask AI, and WS replay checks |
| `npm run db:migrate` | Apply SQL migrations from `apps/server/migrations/` |
| `npm run db:seed` | Seed accounts and 7 matches across 14 distinct nations (supports `--force-reset`) |
| `npm --workspace apps/server run db:cleanup` | Remove synthetic test chat messages and temporary integration-test users |
| `npm run start:api` / `npm run start:worker` | Production entrypoints (`ROLE=api` / `ROLE=worker`) |

---

## Seeded Test Accounts

| Role | Email | Password |
|---|---|---|
| Admin | `admin@krikbuzz.dev` (overridable via `SEED_ADMIN_EMAIL`) | `Admin@12345` |
| Fan | `fan@krikbuzz.dev` (overridable via `SEED_FAN_EMAIL`) | `Fan@12345` |

Signup (`POST /api/auth/signup`) always creates a `fan`. Admin role is re-read from Postgres on admin routes.

## Seeded Matches (7 Live Fixtures · Dec 22 - Jan 21 Tours)

| ID | Match | Format | Series & Schedule | Venue | Session |
|---|---|---|---|---|---|
| `demo` | India vs Australia | T20 | Super Series T20 - 3rd Match | Wankhede Stadium, Mumbai | Live (always-on loop) |
| `ind-sa-t20` | India W vs South Africa W | T20 | India W in SA · 1st T20I (Dec 22, 5:30 PM IST) | Kingsmead, Durban | Live (dual innings) |
| `nz-aus-test` | New Zealand vs Australia | TEST | NZ in Australia · 3rd Test (Dec 26, 5:00 AM IST) | Melbourne Cricket Ground (MCG) | Live (dual innings) |
| `eng-sa-test` | England vs South Africa | TEST | ENG in SA · Boxing Day 2nd Test (Dec 26, 1:30 PM IST) | SuperSport Park, Centurion | Live (`TEA BREAK`) |
| `sl-nz-odi` | Sri Lanka vs New Zealand | ODI | Sri Lanka in New Zealand · 1st ODI (Jan 16) | Eden Park, Auckland | Live (dual innings) |
| `ban-afg-odi` | Bangladesh vs Afghanistan | ODI | Crescent Trophy - 2nd ODI | ZACS, Chattogram | Live (dual innings) |
| `ire-zim-odi` | Ireland vs Zimbabwe | ODI | Emerald Cup - 1st ODI | Malahide Cricket Club, Dublin | Live |

---

## API Contract

| Method | Path | Auth | Response |
|---|---|---|---|
| GET | `/api/health` | none | `{ "status": "ok" }` |
| GET | `/api/health/deep` | none | `{ status, checks: { postgres, redis/runtime, llmCircuit } }` |
| GET | `/api/metrics` | none | Event loop delay, active sockets, cache hit rates, fan-out stats |
| POST | `/api/auth/signup` `{email,password,name}` | none | `201` `{ token, user }` |
| POST | `/api/auth/login` `{email,password}` | none | `200` `{ token, user }` |
| GET | `/api/auth/me` | bearer | `200` `{ user }` |
| GET | `/api/matches` | none | `[ { id, teams, format, series, venue, totalOvers, status, sessionNote, score, nextSeq } ]` |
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
Every ball receives a gap-free integer `seq` per match enforced by `UNIQUE(match_id, seq)` under a `FOR UPDATE` row lock on `matches`. The client tracks `lastSeq` and reconnects to `/ws?matchId=<id>&since=<lastSeq>`. The hub subscribes to the room first and buffers live events, replays `seq > since` through a single-flight L1/Redis ZSET cache (falling back to Postgres), flushes the buffer dropping `seq <= lastReplayed`, and switches to live mode. On the client, any detected gap triggers `GET /api/matches/:id/balls?since=<lastSeq>`.

**How is AI output kept grounded?**
Ask the Match executes only the 7 fixed SQL tools. Temperature is `0`, tool calls are capped, and a post-generation regex numeric validator extracts every number in the reply (including `over.ball` notation via `overBall`) and verifies it appears in the concatenated tool outputs. Any hallucinated number or out-of-scope prompt is replaced with `"I can't answer that from this match's data."`. Commentary receives only the single ball JSON plus current score and falls back to deterministic templates on validation failure or provider outage.

**How does LLM failover work?**
`apps/server/src/infra/llm/index.ts` reads `GROQ_API_KEY` (`openai/gpt-oss-20b`) as primary and fails over automatically to `GEMINI_API_KEY` (`gemini-flash-lite-latest`), protected by a 30 s circuit breaker after 5 consecutive failures. Blocking Redis Stream consumers (`XREADGROUP BLOCK 2000`) use dedicated duplicated Redis connections so pub/sub, caching, and rate limiting are never blocked.

**What breaks first at 100,000 fans?**
The reconnect storm: simultaneous `since` queries saturate Postgres. Mitigations include single-flight replay coalescing, 800 ms L1 TTL cache, Redis ZSET replay, jittered client backoff, and PgBouncer. Per-node socket fan-out CPU follows next, mitigated by serializing once per room, chunked `setImmediate` 1,000-socket broadcasts, opt-in Redis sharded pub/sub, and horizontal hub replicas. See [ARCHITECTURE.md](./ARCHITECTURE.md) section 9.2.

---

## Verified Test Results

- `npm run build`: passed cleanly (`@krikbuzz/server` `tsc` and `@krikbuzz/web` `tsc -b && vite build`; `WagonWheel3D` lazy-chunked separately).
- `npm test`: **6 test files passed, 31/31 tests passed** (`charts`, `wagonAnalytics`, `domain`, `rateLimit`, `scale`, stateless `api` contract).
- `npm run test:load` (local Node `ws`): **50 WS clients, p99 spread = 181 ms, 0 errors**.
- `npm run test:load` (live Neon Functions WSS): **50 WS clients, 6 full-fanout balls, p99 spread = 217 ms, 0 errors**.
- Live `KrikStat AI` verification: 10 grounded queries (wickets fallen, top 3 economy bowlers, best strike rate, most sixes, last 6 balls, top scorer, current score, over summary) returned exact grounded stats without false refusals.
- Playwright E2E (`apps/server/test/e2e/verify-ui.mjs`): verified guest and logged-in flows on both `http://localhost:5173` and `https://krikbuzz.vercel.app` (7 matches across 14 distinct teams, `flag-icons`, 3D Wagon Wheel & lenses, dual-innings live graphs with `Runs`/`Overs` axes, two-tab commentary, Fan Zone guest lock, predictions, `KrikStat AI`, 360 px mobile layout, 0 console errors).

---

## Git Workflow

Development follows small feature commits on `dev`, merged regularly into `main` (`git merge --no-ff dev`).

---

## AI Usage Log

### In the Product

| Feature | Model / Provider | Input | Guardrail |
|---|---|---|---|
| Ball commentary | Groq `openai/gpt-oss-20b` (Gemini `gemini-flash-lite-latest` fallback) | Single ball JSON + current score | Numeric validator, template fallback, async |
| Ask the Match | Same | User question + 7 fixed SQL tool outputs | Temp 0, `overBall` numeric validator, strict refusal |
| Chat moderation | Same | Chat text | Blocklist pre-filter, 5-min SHA-256 cache, `422` on flag |
| Innings summary | Same | Tool-derived innings stats | JSON array schema, numeric validator |

### In Development

| Date | Tool | Used For |
|---|---|---|
| 2026-12-21 | Shreyansh (myself) | Drafted initial `README.md`, `ARCHITECTURE.md`, and `.env.example` |
| 2026-12-21 | Gemini | Full-stack implementation, Gradient Beige & Orange UI + hero illustration + logo, 3D Wagon Wheel replay & Pitch Map density heatmap, dual-language commentary, format-aware live graphs, 14-nation seeding, 100k-scale safeguards, Neon Functions + Vercel deployment, tests, and documentation |
