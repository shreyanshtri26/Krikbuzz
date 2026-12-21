# Krikbuzz Live: Architecture

This document covers the high-level design (HLD), the low-level design (LLD) broken into small reusable components, the data model, and how the system handles fault tolerance, caching, scaling, async work, ACID guarantees and trade-offs.

> All diagrams are Mermaid, so GitHub renders them inline.

---

## 0. What Breaks First at 100,000 Fans (Implemented Mitigations)

| Bottleneck at 100k | Symptom | Mitigation Implemented |
|---|---|---|
| Reconnect storm on `/ws` | Thousands of simultaneous `since=0` DB queries exhaust Postgres pool | Single-flight replay coalescing (`inFlightReplays`) + 800 ms L1 TTL cache in `ws/hub.ts` (and shared per-isolate room cache in `neon-entry.ts`) |
| Single-thread broadcast stall | Synchronous loop over 20k+ sockets blocks Node event loop | Chunked `1000`-socket `setImmediate` room broadcast with pre-serialized payload reuse + slow-consumer eviction |
| Repeated LLM `Ask` calls | Viral question spikes burn LLM quota and latency | Per-user `10 / 60s` sliding-window limit + 30 s `(matchId, seq, normalizedQuestion)` answer cache |
| Viral chat & moderation flood | Thousands of fans posting identical cheers hammer WS & LLM | Room-level flood cap (`30 msgs / 2s`) + 5-min SHA-256 moderation decision cache |
| Global `PSUBSCRIBE match:*` fan-out | Every WS hub receives traffic for all matches | Opt-in Redis Cluster sharded pub/sub (`REDIS_SHARDED_PUBSUB=true` using `SPUBLISH`/`SSUBSCRIBE`) |
| Postgres connection limits | Stateless replicas open too many direct connections | Opt-in `pgbouncer` transaction-pooling service (`--profile scale`) in `docker-compose.yml` |
| Blind tail latency | Lag & cache hit regressions go unnoticed | Runtime `GET /api/metrics` endpoint exposing `monitorEventLoopDelay`, memory RSS, cache hits, coalesced replays, and throttled counts |

---

## 1. Goals and constraints

| Requirement | Target | How it is met |
|---|---|---|
| Ball reaches every fan | < 1 s p99 (50 clients in the test, 100k as the design target) | Write to Postgres, publish to Redis, fan out in memory from each WS node |
| Reconnect without missing a ball | 0 gaps, in order | Integer `seq` per match, `since=<seq>` replay, subscribe-then-replay with dedup |
| Scoreboard correct to the ball | Exact | Derived from the ball log in the same DB transaction (event sourcing) |
| One prediction per fan per over | Enforced by the DB | `UNIQUE(match_id, user_id, innings, over)` plus a lock check inside the transaction |
| AI never blocks the feed | Async | Commentary runs on a queue; the ball is broadcast first and commentary follows as a separate message |
| AI never invents a number | Grounded | Ask runs on fixed tools over SQL, then a numeric validator rejects any number the tools did not return |

---

## 2. High-level design (HLD)

```mermaid
flowchart LR
  subgraph Clients
    W[React PWA<br/>mobile-first]
    T[Contract / load tests<br/>50 WS clients]
  end

  LB[Load balancer<br/>sticky-free, WS upgrade]

  subgraph App["Node.js app tier (stateless, N replicas)"]
    API1[API + WS hub #1]
    API2[API + WS hub #2]
  end

  subgraph Workers["Workers (separate processes)"]
    SIM[Ball simulator<br/>leader-elected]
    AIW[AI worker<br/>commentary, summary]
    SCO[Over scorer]
    PUSH[Push notifier]
  end

  PG[(Postgres<br/>source of truth)]
  RD[(Redis<br/>pub/sub, streams,<br/>cache, rate limits)]
  LLM[[LLM provider<br/>Groq / Gemini via adapter]]
  WP[[Web Push service]]

  W -- HTTPS REST --> LB
  W -- WSS /ws --> LB
  T --> LB
  LB --> API1 & API2
  API1 & API2 -- SQL --> PG
  API1 & API2 -- SUB match:* / GET cache --> RD
  SIM -- tx: insert ball --> PG
  SIM -- PUBLISH + XADD --> RD
  RD -- XREADGROUP --> AIW & SCO & PUSH
  AIW --> LLM
  AIW -- commentary --> PG
  AIW -- PUBLISH commentary --> RD
  SCO -- tx: score over --> PG
  PUSH --> WP
  API1 & API2 -- moderation / ask --> LLM
```

**Request paths**

1. **Hot path (ball):** Simulator → Postgres transaction (ball, scoreboard, over state) → commit → Redis `PUBLISH match:{id}` → every WS node → every socket subscribed to that match. There is no LLM call and no extra DB read on this path.
2. **Warm path (async):** Simulator → Redis Stream `stream:balls` → consumer groups (AI commentary, over scorer, push notifier). Each group acks independently and retries on failure.
3. **Cold path (REST):** auth, match list, replay, predictions, leaderboard, chat, ask.

---

## 3. Component breakdown (LLD)

The system splits into four layers. Each box is a small module with one job and a narrow interface, so it can be reused or replaced without touching its neighbours.

```mermaid
flowchart TB
  subgraph Web["apps/web (React + Vite PWA)"]
    direction TB
    UI1[ScoreboardCard]
    UI2[BallFeed]
    UI3[PredictionPanel]
    UI4[Leaderboard]
    UI5[ChatPanel]
    UI6[AskMatch + VoiceInput]
    UI7[InningsSummary]
    H1[useMatchSocket<br/>reconnect + seq + gap fill]
    H2[useApi<br/>fetch + auth + errors]
    H3[useAuth]
    S1[Service worker<br/>offline scorecard + push]
    UI1 & UI2 & UI3 & UI4 & UI5 --> H1
    UI3 & UI4 & UI5 & UI6 --> H2
    H2 --> H3
  end

  subgraph Server["apps/server (Node + Express + ws)"]
    direction TB
    subgraph Http["HTTP layer"]
      R1[routes/auth]
      R2[routes/matches]
      R3[routes/predictions]
      R4[routes/chat]
      R5[routes/ask]
      R6[routes/admin]
      M1[mw/authenticate]
      M2[mw/requireRole]
      M3[mw/validate zod]
      M4[mw/rateLimit]
      M5[mw/errorHandler]
    end
    subgraph Domain["Domain services (pure logic, no I/O)"]
      D1[scoreboard.apply ball]
      D2[predictions.bucketOf / points]
      D3[overs.isLegal / overOf]
      D4[ask.validateNumbers]
    end
    subgraph Infra["Infrastructure adapters"]
      I1[db pool + tx helper]
      I2[repos: users, balls,<br/>predictions, chat, commentary]
      I3[bus: publish / subscribe]
      I4[cache: balls, scoreboard, leaderboard]
      I5[llm: complete / moderate / tools]
      I6[queue: Redis Streams]
      I7[lock: leader election]
    end
    WS[ws/hub<br/>rooms by matchId]
  end

  subgraph Workers["apps/server workers (same codebase, different entrypoints)"]
    W1[simulator]
    W2[commentaryWorker]
    W3[overScorer]
    W4[summaryWorker]
    W5[pushWorker]
  end

  Http --> Domain
  Http --> Infra
  WS --> I3 & I2 & I4
  Workers --> Domain & Infra
```

### 3.1 Server modules

| Module | Responsibility | Reused by |
|---|---|---|
| `db/tx.ts` | `withTx(fn)`: BEGIN, run, COMMIT or ROLLBACK, retry on serialization failure (`40001`) up to 3 times | Simulator, predictions, scorer, signup |
| `repos/*` | Parameterised SQL only, no business rules | Everything |
| `domain/scoreboard.ts` | `apply(state, ball) → state`. Pure function, unit-tested. Legal balls count toward overs; wides and no-balls do not | Simulator, replay rebuild, Ask tools |
| `domain/predictions.ts` | `bucketOf(runs)`, `points(predicted, actual)` gives 10 for an exact bucket, 3 for the adjacent bucket, 0 otherwise | Scorer, tests |
| `bus/` | `publish(channel, msg)`, `subscribe(channel, handler)` over Redis, with an in-memory fallback for single-node dev | Simulator, WS hub, chat, AI worker |
| `cache/` | Read-through helpers: `recentBalls`, `scoreboard`, `leaderboard` | WS hub, REST |
| `queue/` | Redis Streams `XADD` / `XREADGROUP` / `XACK` with a pending-entry reclaimer | All workers |
| `llm/` | One provider-agnostic interface (`complete`, `moderate`, `runTools`), with timeout, retry and circuit breaker. Providers are picked from env | Commentary, chat, ask, summary |
| `lock/` | `SET key id NX PX 10000` plus heartbeat renewal. Only the holder runs the simulator | Simulator, summary |
| `ws/hub.ts` | Accept `/ws?matchId&since`, auth optional, rooms per match, heartbeat ping every 15 s, backpressure guard | n/a |
| `mw/*` | auth, role, validation, rate limit, error mapping (`ZodError` → 400, `ModerationError` → 422, `RateLimitError` → 429) | All routes |

### 3.2 Web modules

| Module | Responsibility |
|---|---|
| `useMatchSocket(matchId)` | Keeps `lastSeq` in memory and `localStorage`, reconnects with jittered exponential backoff (0.5 s to 10 s), sends `since=lastSeq`, drops duplicates (`seq <= lastSeq`), and on a gap (`seq > lastSeq + 1`) fetches `/balls?since=lastSeq` before applying |
| `useApi` | Adds the Bearer token, maps HTTP errors to typed UI errors, retries GETs once |
| UI components | Each has loading, empty and error states. ARIA live region on the scoreboard (`aria-live="polite"`) |
| Service worker | Cache-first for the app shell, stale-while-revalidate for `/api/matches/:id/balls` and the scoreboard, push handler for wickets |

---

## 4. Key flows

### 4.1 Ball pipeline (hot path, ACID)

```mermaid
sequenceDiagram
  autonumber
  participant SIM as Simulator (leader)
  participant PG as Postgres
  participant R as Redis
  participant HUB as WS hub (each node)
  participant F as Fans
  participant Q as Stream consumers

  SIM->>PG: BEGIN
  SIM->>PG: SELECT next_seq FROM matches WHERE id=$1 FOR UPDATE
  SIM->>PG: INSERT balls (match_id, seq, innings, over, ball, runs, extras, wicket...)
  SIM->>PG: UPDATE matches SET next_seq, score snapshot
  SIM->>PG: UPDATE overs SET status='locked' (first legal ball of over)
  SIM->>PG: COMMIT
  SIM->>R: PUBLISH match:demo {type:"ball", seq, ...}
  SIM->>R: ZADD balls:demo seq json (cap 600)
  SIM->>R: XADD stream:balls
  R-->>HUB: message
  HUB-->>F: ws.send (pre-serialised once per room)
  R-->>Q: XREADGROUP (commentary, scorer, push)
```

The `UNIQUE(match_id, seq)` constraint and the `FOR UPDATE` row lock on `matches` make `seq` gap-free and strictly increasing even if two simulators ever run at once. A split-brain simulator would fail on the unique constraint and roll back.

If the process crashes between COMMIT and PUBLISH, the ball is safe in Postgres. Fans see a `seq` gap on the next ball and fill it through REST. A **startup reconciler** also republishes any ball with `seq > redis:last_published:{match}`.

### 4.2 Reconnect and replay (no missed ball, strict order)

```mermaid
sequenceDiagram
  autonumber
  participant C as Client (lastSeq=41)
  participant HUB as WS hub
  participant R as Redis
  participant PG as Postgres

  C->>HUB: GET /ws?matchId=demo&since=41
  HUB->>HUB: join room, set mode=BUFFERING (live balls go to a per-socket buffer)
  HUB->>R: ZRANGEBYSCORE balls:demo (41 +inf
  alt cache covers since
    R-->>HUB: balls 42..57
  else cache miss / cold
    HUB->>PG: SELECT * FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq LIMIT 5000
    PG-->>HUB: balls 42..57
  end
  HUB-->>C: send 42..57 in order
  HUB->>HUB: flush buffer, drop seq <= 57, set mode=LIVE
  HUB-->>C: live 58, 59 ...
```

The order is **subscribe first, then replay, then flush the buffer with dedup**. This closes the race where a ball is published between the replay query and the subscription. The client dedups as well, so any duplicate is harmless (delivery is at-least-once and processing is idempotent).

### 4.3 Predictions: lock and score

```mermaid
stateDiagram-v2
  [*] --> open: previous over completed (or innings start)
  open --> locked: first legal ball of the over committed
  locked --> completed: 6th legal ball committed
  completed --> scored: overScorer tx (idempotent)
  scored --> [*]
```

- **Submit** (`POST /predictions`) runs in one transaction: `SELECT status FROM overs WHERE ... FOR SHARE`. If the status is not `open`, return `409 over_locked`. Otherwise `INSERT ... ON CONFLICT DO NOTHING RETURNING id`, and if no row comes back return `409 already_predicted`. Taking the share lock on the over row means the simulator's `UPDATE overs SET status='locked'` waits for in-flight submits to finish, so a prediction can never land after the lock.
- **Score** (`overScorer`) runs in one transaction: `INSERT INTO over_results (match, innings, over, runs) ON CONFLICT DO NOTHING`. Only if that inserted a row does it run `UPDATE predictions SET points = CASE ... END` and `UPDATE leaderboard SET points = points + ...`. Because of this, replaying the stream message is a no-op (exactly-once effect from at-least-once delivery).
- **Leaderboard** has Postgres as the source of truth, mirrored to a Redis ZSET `lb:{match}` after commit. `GET /leaderboard` reads the ZSET (top 50) and falls back to SQL.

### 4.4 Chat (rate limit, moderation)

```mermaid
sequenceDiagram
  participant C as Client
  participant API
  participant R as Redis
  participant LLM
  participant PG
  C->>API: POST /chat {text}
  API->>R: sliding window ZSET chat:rl:{user} (5 per 10 s)
  alt over limit
    API-->>C: 429 Retry-After
  end
  API->>API: local blocklist pre-filter (fast, no LLM)
  API->>LLM: moderate(text) with 1.5 s timeout
  alt flagged
    API-->>C: 422 {error:"message_blocked", reason}
  else LLM down / timeout
    API->>API: fail closed for blocklist hits, fail open + flag for review otherwise
  end
  API->>PG: INSERT chat_messages
  API->>R: PUBLISH match:{id} {type:"chat", ...}
  API-->>C: 201
```

### 4.5 Ask the match (grounded, no invented numbers)

```mermaid
flowchart LR
  Q[question] --> G{Guardrail:<br/>in-scope?}
  G -- no --> X[Refuse: I can only answer<br/>from this match's data]
  G -- yes --> LLM1[LLM with tools only<br/>no free numbers]
  LLM1 -->|tool calls| T[(Fixed SQL tools)]
  T --> LLM1
  LLM1 --> V{validateNumbers:<br/>every number in the answer<br/>appears in tool output?}
  V -- no --> X2[Refuse / return<br/>tool-derived template]
  V -- yes --> A[answer + sources]
```

**Tool names (fixed, kept exactly):**

| Tool | Returns |
|---|---|
| `get_scoreboard(match_id)` | runs, wickets, overs, run rate per innings |
| `get_batting_stats(match_id, innings?)` | per batter: runs, balls, 4s, 6s, strike rate |
| `get_bowling_stats(match_id, innings?)` | per bowler: overs, runs, wickets, economy |
| `get_top_scorer(match_id)` | batter with the most runs |
| `get_over_summary(match_id, innings, over)` | balls of that over |
| `get_recent_balls(match_id, n)` | last n balls |
| `get_wickets(match_id)` | dismissals in order |

**Guardrails**

1. The system prompt says to answer only from tool output and to reply exactly `"I can't answer that from this match's data."` when unsure.
2. A post-check extracts every number from the answer with a regex and requires each one to be present in the concatenated tool results. If any number fails, the answer is replaced by the refusal.
3. Temperature is 0, the tool-call loop is capped at 4 steps, and output is capped at 120 tokens.
4. Commentary gets only the single ball JSON plus the current score. The prompt forbids names or stats that are not present, and the same numeric validator runs on it. If validation fails, a deterministic template (`"FOUR! Driven through covers."`) is used instead.

### 4.6 Innings summary (G2) and push (bonus)

- When the scorer sees the last legal ball of an innings or the 10th wicket, it does `XADD stream:innings_end`. The `summaryWorker` builds stats with the same tools and asks for 3 highlights in JSON, validates the numbers, stores the result in `innings_summaries`, and publishes `{type:"summary"}`.
- `pushWorker` consumes `stream:balls`. For `wicket=true` it sends Web Push to `push_subscriptions` for that match. Failed endpoints (410) are deleted.

---

## 5. Data model

```mermaid
erDiagram
  users ||--o{ predictions : makes
  users ||--o{ chat_messages : writes
  users ||--o{ push_subscriptions : has
  matches ||--o{ balls : has
  matches ||--o{ overs : has
  matches ||--o{ predictions : has
  matches ||--o{ chat_messages : has
  matches ||--o{ innings_summaries : has
  balls ||--o| commentary : "described by"
  overs ||--o| over_results : "scored as"

  users {
    uuid id PK
    citext email UK
    text password_hash "bcrypt 12"
    text name
    text role "CHECK in (fan, admin)"
    timestamptz created_at
  }
  matches {
    text id PK "e.g. demo"
    text team_a
    text team_b
    text status "scheduled | live | completed"
    int next_seq
    jsonb score_snapshot "derived, rebuildable"
  }
  balls {
    bigserial id PK
    text match_id FK
    int seq "UNIQUE(match_id, seq)"
    smallint innings
    smallint over_no
    smallint ball_in_over
    boolean is_legal
    text batter
    text bowler
    smallint runs_bat
    smallint extras
    text extra_type "wd | nb | b | lb | null"
    boolean is_wicket
    text dismissal
    timestamptz created_at
  }
  overs {
    text match_id PK
    smallint innings PK
    smallint over_no PK
    text status "open | locked | completed"
  }
  over_results {
    text match_id PK
    smallint innings PK
    smallint over_no PK
    smallint runs
    text bucket
  }
  predictions {
    bigserial id PK
    uuid user_id FK
    text match_id FK
    smallint innings
    smallint over_no
    text bucket "CHECK in (0-5, 6-10, 11+)"
    smallint points "null until scored"
  }
  leaderboard {
    text match_id PK
    uuid user_id PK
    int points
  }
  chat_messages {
    bigserial id PK
    text match_id FK
    uuid user_id FK
    text text
    text moderation "ok | flagged"
    timestamptz created_at
  }
  commentary {
    text match_id PK
    int seq PK
    text line
    text source "llm | template"
  }
  innings_summaries {
    text match_id PK
    smallint innings PK
    jsonb highlights
  }
  push_subscriptions {
    uuid user_id FK
    text endpoint PK
    jsonb keys
  }
```

**Indexes:** `balls(match_id, seq)` unique, used for replay by range scan. `predictions(match_id, user_id, innings, over_no)` unique. `predictions(match_id, innings, over_no)` for scoring. `chat_messages(match_id, id desc)`. `leaderboard(match_id, points desc)`.

**Wire format (WS message)**

```json
{ "type": "ball", "seq": 58, "matchId": "demo", "innings": 1, "over": 7, "ball": 3,
  "runs": 4, "extras": 0, "extraType": null, "isLegal": true, "wicket": false,
  "batter": "A. Sharma", "bowler": "K. Rao",
  "score": { "runs": 61, "wickets": 2, "overs": "7.3", "runRate": 8.13 } }
```

Other message types: `commentary {seq, line}`, `chat {...}`, `leaderboard {top}`, `over {status}`, `summary {...}`. Only `ball` carries the replay `seq`.

---

## 6. ACID properties: where and how

| Property | Applied where |
|---|---|
| **Atomicity** | Ball insert, score snapshot update and over lock all go in one `withTx`. Over scoring (result, prediction points, leaderboard) goes in one transaction. Signup (user and role) goes in one transaction. |
| **Consistency** | DB constraints carry the rules: `UNIQUE(match_id, seq)`, `UNIQUE` prediction per over, `CHECK(role IN ...)`, `CHECK(bucket IN ...)`, foreign keys. The score snapshot can always be rebuilt from `balls` with `scoreboard.apply`, and a nightly or on-boot check compares the two. |
| **Isolation** | `READ COMMITTED` plus explicit row locks (`FOR UPDATE` on the match row for seq allocation, `FOR SHARE` on the over row for prediction submits). `withTx` retries on `40001` or `40P01`. |
| **Durability** | Postgres WAL with `synchronous_commit=on` for balls and predictions. Redis is cache and transport only and can be lost entirely without losing data. |

---

## 7. Fault tolerance

| Failure | Effect | Mitigation |
|---|---|---|
| WS node dies | Its fans disconnect | Client reconnects with backoff to any node and replays from `since`. Nodes are stateless. |
| Redis down | No cross-node fan-out, no cache | Balls are still committed. Hub falls back to polling Postgres `seq > last` every 500 ms (degraded mode). Rate limiter falls back to in-process. |
| Postgres down | Simulator can't write | Simulator pauses and retries with backoff. It never broadcasts an uncommitted ball. Reads serve from Redis cache. `/api/health` reports `degraded` on a separate `/api/health/deep`, while `/api/health` stays `{status:"ok"}` for liveness. |
| Simulator crashes | No new balls | Leader lock TTL of 10 s, so a standby takes over and continues from `matches.next_seq`. |
| Crash between commit and publish | One ball not broadcast | Client gap detection plus a startup reconciler that republishes from `last_published`. |
| LLM down, slow or rate-limited | No commentary, ask fails | Circuit breaker (5 failures, then open for 30 s). Commentary falls back to a template. Ask returns 503 with a friendly message. Moderation uses blocklist-only mode. The live feed is never affected. |
| Worker crashes mid-message | Message un-acked | Redis Streams pending list. `XAUTOCLAIM` after 30 s, and idempotent handlers (PK on `commentary(match,seq)`, `over_results`). |
| Slow client | Memory growth on server | If `ws.bufferedAmount > 1 MB`, close with code 4008. The client reconnects and replays. |
| Poison message | Infinite retry | After 5 deliveries, move it to `stream:dlq` and log it. |

**Graceful shutdown:** on SIGTERM the node stops accepting, sends close code 1012 (service restart) to sockets, drains HTTP, releases the leader lock and closes pools.

---

## 8. Caching

| Key | Type | TTL / size | Written by | Read by |
|---|---|---|---|---|
| `balls:{match}` | ZSET score=seq | last 600 balls | simulator after commit | WS replay, `/balls?since` |
| `sb:{match}` | STRING json | no TTL, overwritten each ball | simulator | `/matches`, initial page load |
| `lb:{match}` | ZSET | no TTL | scorer after commit | `/leaderboard` |
| `chat:rl:{user}` | ZSET | 10 s window | chat route | chat route |
| `cm:{match}:{seq}` | STRING | 1 h | AI worker | replay enrich |
| `redis:last_published:{match}` | STRING | no TTL | simulator after commit | startup reconciler |
| HTTP | `Cache-Control: public, max-age=1` on `/matches`, `ETag` on `/balls` | n/a | n/a | CDN / browser |

The policy is **cache-aside with write-after-commit**: the cache is only ever written after a successful DB commit, so it can be stale but is never ahead of the truth. Any miss falls through to Postgres.

---

## 9. Scaling

### 9.1 Two hubs (G1)

Every node runs `SUBSCRIBE match:*` (pattern) on one Redis connection. Rooms are a local `Map<matchId, Set<WebSocket>>`. The load balancer needs no stickiness because any node can serve any fan, and replay comes from the shared DB or cache.

### 9.2 What breaks first at 100,000 fans

Fans for one match all receive the same message, so per ball the work is 100k socket writes.

| Order | Bottleneck | Symptom | Fix |
|---|---|---|---|
| 1 | **Reconnect storm** after a deploy or network blip: 100k `since` queries hit Postgres at once | DB CPU and connection pool saturate, replay p99 goes to seconds | Serve replay from the Redis ZSET (already in place), coalesce identical `since` ranges per node (single-flight), add jitter to the client backoff, use PgBouncer |
| 2 | **Per-node socket fan-out**: one Node event loop with about 20–30k sockets × JSON.stringify | Event-loop lag above 200 ms | Serialise once per room (already done), scale out to 5–8 nodes, use `uWebSockets.js`, raise `ulimit -n` |
| 3 | **Chat** at 100k users | Message flood, moderation LLM cost | Shard chat rooms, sample or batch moderation, slow-mode |
| 4 | **LLM rate limits** | Commentary lag | Commentary is one call per ball, not per user, so it is fine. Ask needs a per-user quota and caching of identical questions per `seq` |
| 5 | Redis single instance | Pub/sub CPU | Redis Cluster with sharded pub/sub (`SPUBLISH`), or move to NATS |

---

## 10. Async and communication patterns

| Pattern | Used for | Why |
|---|---|---|
| Pub/sub (Redis `PUBLISH`) | Ball, chat, commentary fan-out to WS nodes | Fire-and-forget, lowest latency. Losses are covered by `seq` replay. |
| Streams with consumer groups (`XADD`/`XREADGROUP`) | Commentary, scoring, push, summary | At-least-once, retry, DLQ, independent consumers |
| REST (JSON) | Commands and queries | Simple, contract-testable |
| WebSocket (server → client push) | Live events | Full duplex, a single connection |
| Idempotency keys | Scorer, commentary, signup | Safe retries |

---

## 11. Security

- Passwords use bcrypt (cost 12). JWT is HS256 with a 24 h expiry and `sub`, `role` claims. The role is re-read from the DB for admin routes.
- `requireRole('admin')` guards `POST /api/matches/:id/simulate`. Signup always creates `fan`, and admins are created only by seed or migration.
- zod validation on every body. Parameterised SQL only. Helmet, CORS allowlist, 100 kB body limit.
- Login has its own rate limit (10 per minute per IP) to blunt brute force.
- Chat text is escaped on render (React default) and capped at 280 characters.

---

## 12. Trade-offs

| Decision | Chosen | Alternative | Why |
|---|---|---|---|
| Realtime transport | Native `ws` | Socket.IO | Smaller, exact control over the wire format the test expects, and no hidden polling fallback |
| Fan-out bus | Redis pub/sub | Kafka, NATS | Already needed for cache and rate limiting, so one fewer moving part. Pub/sub loss is acceptable because seq replay repairs it |
| Score storage | Ball log plus derived snapshot | Store only the snapshot | The log gives replay, audit and rebuild. The snapshot gives O(1) reads |
| Seq allocation | Row lock on `matches` | DB sequence | A Postgres `SEQUENCE` can leave gaps on rollback, and clients treat a gap as a missed ball |
| Outbox | Publish after commit plus reconciler | Full transactional outbox table | Simpler. Gaps self-heal through client gap-fill. Move to a full outbox if more event types need guarantees |
| Monorepo, one server codebase | API, hub and workers share code with different entrypoints | Microservices | Reuse of domain and infra modules, one deploy artifact, still scales per process type |
| AI grounding | Fixed tools plus numeric validator | RAG over text | Stats are structured, so SQL is exact. A validator is cheaper and stricter than trusting the prompt |
| Moderation failure mode | Fail open with a flag, except blocklist hits | Fail closed | Chat should stay usable during an LLM outage. Clear abuse is still caught by the blocklist |
