# Krikbuzz Live 🏏

A real-time cricket match centre: a live scoreboard, a ball-by-ball feed, over predictions, a leaderboard, fan chat and "Ask the match". Every ball reaches every connected fan in under a second, and a fan who reconnects catches up without missing a ball.

> Design details (HLD/LLD diagrams, data model, ACID, fault tolerance, caching, scaling, trade-offs) are in **[ARCHITECTURE.md](./ARCHITECTURE.md)**.

---

## Architecture at a glance

```mermaid
flowchart LR
  W[React PWA] -- REST --> LB[Load balancer]
  W -- WSS /ws --> LB
  LB --> N1[Node API + WS hub #1] & N2[Node API + WS hub #2]
  N1 & N2 --> PG[(Postgres)]
  N1 & N2 <--> RD[(Redis pub/sub + cache)]
  SIM[Ball simulator] --> PG
  SIM --> RD
  RD --> AI[AI worker] --> LLM[[LLM]]
  RD --> SC[Over scorer] --> PG
  RD --> PU[Push worker]
```

**Stack:** React + Vite (PWA) · Node 22 + Express · `ws` · Postgres 16 · Redis 7 · Groq / Gemini (pluggable) · Vitest + Supertest · Docker Compose

### Repository layout

```
krikbuzz/
├─ apps/
│  ├─ server/
│  │  ├─ src/
│  │  │  ├─ http/        routes/*, middleware/* (auth, role, validate, rateLimit, errors)
│  │  │  ├─ ws/          hub.ts (rooms, replay, backpressure)
│  │  │  ├─ domain/      scoreboard, predictions, overs, ask-validator (pure, unit tested)
│  │  │  ├─ infra/       db/tx, repos/*, bus, cache, queue, llm/*, lock
│  │  │  ├─ workers/     simulator, commentary, overScorer, summary, push
│  │  │  └─ main.ts      entrypoint (ROLE=api|worker|all)
│  │  ├─ migrations/
│  │  └─ test/           unit/*, contract/*, load/ws-50-clients.ts
│  └─ web/
│     └─ src/            components/*, hooks/useMatchSocket, hooks/useApi, sw.ts
├─ docker-compose.yml    postgres, redis, api x2, worker, web, nginx
├─ .env.example
├─ README.md
└─ ARCHITECTURE.md
```

---

## Setup

### Prerequisites
Node 22+, Docker (for Postgres and Redis), and one LLM API key (Groq has a free tier).

### Quick start (Docker, everything)
```bash
cp .env.example .env          # set LLM_API_KEY and JWT_SECRET
docker compose up --build     # postgres, redis, 2 API/WS nodes behind nginx, worker, web
# web:  http://localhost:5173
# api:  http://localhost:8080/api/health  → {"status":"ok"}
```

### Local dev (hot reload)
```bash
cp .env.example .env
docker compose up -d postgres redis
npm install
npm run db:migrate && npm run db:seed
npm run dev                   # server (api + worker) and web together
```

### Scripts
| Command | What it does |
|---|---|
| `npm run dev` | Server and web with hot reload |
| `npm test` | Unit and contract tests |
| `npm run test:load` | 50 WebSocket clients, asserts every ball arrives within 1 s |
| `npm run test:integration` | Live end-to-end API, RBAC, prediction `409`, chat `422`/`429`, Ask AI, WS replay |
| `npm run db:migrate` / `db:seed` | Schema, demo match, test users |
| `npm run start:api` / `start:worker` | Production entrypoints (`ROLE=api` / `ROLE=worker`) |

---

## Test logins

| Role | Email | Password |
|---|---|---|
| Admin | `admin@krikbuzz.dev` | `Admin@12345` |
| Fan | `fan@krikbuzz.dev` | `Fan@12345` |

The seed creates both accounts (overridable in `.env`). Signup always creates a `fan`.

---

## API (contract, names kept exactly)

| Method | Path | Auth | Response |
|---|---|---|---|
| GET | `/api/health` | none | `{ "status": "ok" }` |
| GET | `/api/health/deep` | none | `{ status, checks: { postgres, redis, llmCircuit } }` |
| POST | `/api/auth/signup` `{email,password,name}` | none | `{ token, user }` |
| POST | `/api/auth/login` `{email,password}` | none | `{ token, user }` |
| GET | `/api/matches` | none | `[ { id, teams, status, score } ]` |
| GET | `/api/matches/:id/balls?since=<seq>` | none | `{ "balls": [...] }` with every ball where `seq > since`, in order |
| WS | `/ws?matchId=<id>&since=<seq>` | optional | missed balls in order, then live `{ "type":"ball", "seq":n, ... }` |
| POST | `/api/matches/:id/predictions` `{innings, over, bucket}` | fan | `201`, `409 over_locked`, `409 already_predicted` |
| GET | `/api/matches/:id/leaderboard` | none | `{ entries:[{user, points}] }` |
| POST | `/api/matches/:id/chat` `{text}` | fan | `201`, `429` rate limit (5 per 10 s), `422` blocked by moderation |
| POST | `/api/matches/:id/ask` `{question}` | fan | `{ "answer": "..." }` |
| POST | `/api/matches/:id/simulate` | **admin** | `202`, `403` for fans |

`bucket` is one of `"0-5"`, `"6-10"`, `"11+"`. Scoring gives 10 points for the exact bucket and 3 for the adjacent one.

**Ask the match tool names:** `get_scoreboard`, `get_batting_stats`, `get_bowling_stats`, `get_top_scorer`, `get_over_summary`, `get_recent_balls`, `get_wickets`.

---

## How it works (walkthrough answers)

**How does a reconnecting fan get missed balls?**
Every ball has a gap-free integer `seq` per match, enforced by `UNIQUE(match_id, seq)` and allocated under a row lock. The client stores `lastSeq` and reconnects to `/ws?matchId=demo&since=lastSeq`. The hub **subscribes first** and buffers live balls, **then** replays `seq > since` from the Redis ZSET (falling back to Postgres), **then** flushes the buffer, dropping anything at or below the last replayed `seq`. The client also dedups, and if it ever sees a gap it fills it through `GET /balls?since=`.

**How do you stop the AI from inventing stats?**
(1) Ask answers only through fixed SQL tools. The LLM never sees raw tables or the internet. (2) Temperature is 0 and the prompt requires a refusal when the data can't answer. (3) A **numeric validator** extracts every number in the answer and rejects the answer if any number is missing from the tool outputs, replacing it with a refusal. Commentary gets only the current ball's JSON, goes through the same validator, and falls back to a template.

**What breaks first at 100,000 fans?**
The **reconnect storm**: after a blip, 100k `since` queries arrive at once. Mitigations are serving replay from the Redis cache, single-flight coalescing of identical ranges, client jitter and PgBouncer. Next comes per-node fan-out CPU, which needs more hub nodes and pre-serialised messages. Full table in [ARCHITECTURE.md §9.2](./ARCHITECTURE.md#92-what-breaks-first-at-100000-fans).

---

## Feature status

Legend: ✅ done · 🟡 partial · ⬜ planned

| ID | Feature | Status | Notes |
|---|---|---|---|
| M1 | Auth and roles (fan/admin, server-enforced) | ✅ | JWT, bcrypt (cost 12), `requireRole` re-reads DB |
| M2 | Sequenced ball log, scoreboard (legal balls, run rate) | ✅ | `domain/scoreboard.applyBall` pure + unit tests |
| M3 | WS fan-out < 1 s, reconnect replay in order | ✅ | subscribe → buffer → replay → flush with dedup |
| M4 | Predictions: lock, one per over, scoring, live leaderboard | ✅ | DB unique, `FOR SHARE` lock, idempotent scorer |
| M5 | Chat: realtime, 5 per 10 s limit, AI moderation (422) | ✅ | Redis sliding window + in-memory fallback, blocklist + LLM |
| M6a | AI commentary per ball, non-blocking | ✅ | Stream worker, template fallback |
| M6b | Ask the match, grounded, refuses unknowns | ✅ | 7 fixed SQL tools + numeric validator |
| M7 | Responsive, loading/empty/error states, a11y basics | ✅ | Beige & Orange UI, `aria-live` scoreboard, keyboard nav |
| G1 | 2 WS hub instances via Redis pub/sub | ✅ | docker compose `api1`/`api2` behind nginx |
| G2 | AI innings summary with 3 highlights | ✅ | `summaryWorker` |
| B1 | Push notifications for wickets | ✅ | Web Push (VAPID), `pushWorker` |
| B2 | Offline PWA scorecard | ✅ | Service worker (`public/sw.js`), stale-while-revalidate |
| B3 | Voice "Ask the match" | ✅ | Web Speech API (`SpeechRecognition`), text fallback |

Update this table as each feature lands.

---

## Testing

- **Unit:** scoreboard math (wides and no-balls don't count as legal balls, run rate), prediction bucket and points, ask numeric validator, rate limiter window.
- **Contract (Supertest):** every endpoint above, including exact response shapes, status codes, `403` on admin routes for fans, `409` double prediction, `422` moderation, `429` rate limit.
- **Realtime:** reconnect with `since` gives an ordered and complete set with no duplicates. `test:load` runs 50 clients across 2 hubs and asserts p99 under 1 s.
- **Latest verified results:** `npm test` **19/19 passed** · `test:integration` **all live checks passed** (Postgres + Redis) · `test:load` **50 WS clients, 52 full-fanout balls, p99 spread = 181 ms, 0 errors**.

## Deployment

- **Frontend (`apps/web`):** Deployed on Vercel at [https://krikbuzz.vercel.app](https://krikbuzz.vercel.app) (connected to GitHub, wired to Neon Functions).
- **Backend (`apps/server`):** Deployed on **Neon Functions** (`cold-sea-11845503`, `aws-ap-southeast-1`) next to Lakebase Postgres:
  - API: `https://br-blue-term-birm2w7l-krikbuzz.compute.c-5.ap-southeast-1.aws.neon.tech`
  - WebSocket: `wss://br-blue-term-birm2w7l-krikbuzz.compute.c-5.ap-southeast-1.aws.neon.tech/ws`
  - Entrypoint: [apps/server/src/neon-entry.ts](apps/server/src/neon-entry.ts) (`@neon/functions` + Hono + `upgradeWebSocket` + `attachDatabasePool`)
  - Self-hosted Docker Compose (`docker-compose.yml`) remains available for multi-hub Redis pub/sub deployments.

---

## AI usage log

### In the product
| Feature | Model / provider | Input | Guardrail |
|---|---|---|---|
| Ball commentary | `LLM_MODEL` (Groq by default) | Single ball JSON and score only | Numeric validator, template fallback, async |
| Ask the match | same | Question plus tool results | Fixed tools, temperature 0, numeric validator, refusal |
| Chat moderation | same | Message text | Blocklist pre-filter, 1.5 s timeout, 422 on flag |
| Innings summary | same | Tool-derived innings stats | JSON schema, numeric validator |

### In development
| Date | Tool | Used for |
|---|---|---|
| 2026-12-21 | Claude Code (Claude Opus 5.5) | Drafted README.md, ARCHITECTURE.md (HLD/LLD/ER/sequence diagrams) and .env.example |

Add a row for each meaningful AI-assisted change: what was generated, and what was reviewed or changed by hand.
