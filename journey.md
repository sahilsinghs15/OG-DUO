# OG DUO — Build Journey Log

> A running log of what has been built, decided, and verified — handoff doc for planning the next steps.
> Stack: **NestJS 11 (Fastify) · TypeORM (migration-driven) · PostgreSQL (Supabase CLI) · Redis (Docker) · Event-driven domain**

---

## 2026-06-28 — Backend Initialization (Day 1)

### Goal
Stand up a production-shaped NestJS backend shell for the OG DUO platform (relationship-centric co-watching / co-listening app), targeting 100k+ DAU, connected to a local Supabase CLI Postgres stack and a standalone Docker Redis.

### What was done

**1. Project shell generated**
- Scaffolded a real **NestJS 11** project (`@nestjs/cli`), using **npm**.
- Removed Express defaults; the app runs on the **Fastify** HTTP engine (no Express patterns anywhere).
- Module system: `nodenext` (CommonJS, since no `"type": "module"`).

**2. Dependencies installed** (791 packages, clean install)
- Runtime: `@nestjs/platform-fastify`, `@nestjs/config`, `@nestjs/typeorm`, `typeorm`, `pg`, `ioredis`, `@nestjs/passport`, `passport`, `passport-jwt`, `google-auth-library`, `@nestjs/event-emitter`, `class-validator`, `class-transformer`, `dotenv`.
- Dev: `@types/passport-jwt` + the standard Nest/Jest/ESLint toolchain.

**3. Configuration layer (typed registries)** — `src/config/`
- `database.config.ts` — Postgres options + conservative connection pool (`max: 10`, idle reaping) to protect free-tier DB limits. `synchronize: false` enforced. Single `buildTypeOrmOptions()` shared by the app AND the CLI so connections never drift.
- `redis.config.ts` — ioredis options pointing at Docker Redis on port **63799**.
- `auth.config.ts` — JWT secret/expiry + Google OAuth client id.

**4. Application bootstrapping**
- `src/main.ts` — Fastify adapter (`trustProxy: true`), global strict `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`), dev CORS, shutdown hooks, binds to `0.0.0.0:3000`.
- `src/app.module.ts` — global cached `ConfigModule`, `EventEmitterModule` (wildcard event bus for the event-driven domain), `TypeOrmModule.forRootAsync` derived from the typed DB config.

**5. Migration tooling**
- `src/database/data-source.ts` — standalone TypeORM `DataSource` for the CLI, self-loads `.env.development` via dotenv, reuses the same options builder.
- npm scripts: `migration:generate`, `migration:create`, `migration:run`, `migration:revert`.

**6. Modular monolith feature scopes** — `src/modules/`
- `auth/` — Google token verification + custom session state (module shell, providers pending).
- `user/` — `User` entity (uuid, googleSub, email, displayName, avatarUrl, timestamps) + repository module. **Only fully-fleshed domain so far.**
- `duo/` — relationship + Synergy data (shell).
- `lounge/` — YouTube co-watching session state (shell).
- `leaderboard/` — high-performance pair ranks (shell).

**7. Strict TypeScript** — `tsconfig.json` set to `strict: true`.

### Bugs found & fixed (caught by actually building, not just writing code)
1. **`TS2345` in data-source** — `registerAs()`'s factory is typed `T | Promise<T>`; calling it in the CLI failed type-check. Fixed by extracting a plain sync `loadDatabaseConfig()` consumed by both Nest and the CLI.
2. **TypeORM CLI rejected the data-source** — "must contain only one export of DataSource" (had both named + default export). Fixed by keeping only `export const AppDataSource`.
3. **`ValidationPipe` would have been a silent no-op** — missing `class-validator`/`class-transformer`. Added.

### Verified state ✅
- `npm run build` → **exit 0**, all 12 source files compile to `dist/`.
- `npm run migration:show` → loads DataSource, reads `.env.development`, dials **port 54322**, fails only with `ECONNREFUSED` (expected — Supabase not started yet). Migration pipeline is correctly wired end-to-end.

### Infrastructure targets (from `.env.development`)
| Service | Host | Port | Notes |
|---|---|---|---|
| API | 0.0.0.0 | 3000 | Fastify |
| Postgres | localhost | 54322 | Supabase CLI default mapping |
| Redis | localhost | 63799 | Custom Docker mapping |

### NOT done yet (next steps candidates)
- [x] ~~Migrations~~ — **DONE 2026-06-28.** `1782589646644-Migration.ts` generated from the `User` entity and run successfully. `users` table + unique indexes on `googleSub`/`email` confirmed live in Postgres (TypeORM auto-added `CREATE EXTENSION "uuid-ossp"`). `migrations` tracking table created.
- [x] ~~Supabase stack started~~ — Postgres confirmed live on :54322.
- [x] ~~Docker Redis launched~~ — confirmed live on :63799.
- [x] ~~Redis client provider/module~~ — `RedisModule` (global) now instantiates the singleton ioredis client; verified connected at boot.
- [x] ~~`auth/` slice~~ — **DONE & runtime-verified** (see 2026-06-28 auth entry below).
- [x] ~~`auth/` refresh + logout routes~~ — **DONE 2026-06-28** (Option A). `POST /v1/auth/refresh` (single-use rotation + reuse detection) and `POST /v1/auth/logout` (revocation) exposed and E2E-verified.
- [ ] `GOOGLE_CLIENT_ID` in `.env.development` is still a placeholder — real Google logins need the actual OAuth client id set.
- [x] ~~`duo/` entity + migration~~ — **DONE 2026-06-28** (Option B). `duos` table live & constraint-verified.
- [x] ~~`duo/` service + controller + synergy event handler~~ — **DONE 2026-06-28**. `POST /v1/duos/bond`, `GET /v1/duos`, `GET /v1/duos/:id`, plus `@OnEvent('duo.synergy.award')` pipeline.
- [x] ~~Realtime WebSocket gateway~~ — **DONE 2026-06-28**. Authenticated Socket.IO gateway with `duo_room_<uuid>` separation + Spark/Lounge relay pipeline.
- [x] ~~`lounge/` module + first synergy trigger~~ — **DONE 2026-06-28**. Co-watch sessions + continuous-watch milestones emit `duo.synergy.award`.
- [x] ~~`leaderboard/` module + 5 AM IST flush~~ — **DONE 2026-06-28**. ZSET ranks, snapshots, cron flush.
- [x] ~~Something emits `duo.synergy.award`~~ — Lounge now emits it on co-watch milestones (the full loop works end-to-end).
- [ ] Spark Chat persistence is intentionally absent (ephemeral by design) — but no Spark module/service exists yet (relays live only in the gateway).
- [x] ~~Synergy time-decay job~~ — **DONE 2026-06-28**. 3 AM IST cron, set-based −5% UPDATE.
- [x] ~~`beacons/` module (5/day pings)~~ — **DONE 2026-06-28**. Redis-quota, 429 cap, synergy +5, realtime push.
- [x] ~~`audio-orbit/` cross-listening module~~ — **DONE 2026-06-28**. Odesli resolution + session + heartbeat relay.
- [x] ~~Weekly leaderboard flush/rollover~~ — **DONE 2026-06-28**. Monday 05:30 IST cron, ISO-week snapshots.
- [x] ~~Spark Chat module~~ — **DONE 2026-06-28**. Extracted into `modules/spark/` (own SparkGateway: `spark:message` + `spark:typing`).
- [x] ~~Audio Orbit synergy trigger~~ — **DONE 2026-06-28**. Sustained co-listening (300s) → `duo.synergy.award` (+10).
- [x] ~~Automated Jest e2e suite~~ — **DONE 2026-06-28**. `backend/test/` — 8 specs, 46 tests, all green.
- [ ] Remaining: real `GOOGLE_CLIENT_ID`, prod hardening (CORS lockdown, rate limiting, health check), deploy config. No music API keys needed (Odesli is keyless).
- [ ] No WebSocket gateways yet (needed for Lounge player sync + Spark Chat).
- [ ] Event-driven domain handlers (Synergy decay, Duo Beacon daily caps, leaderboard flush) not implemented.
- [ ] Scheduled job for the 5:00 AM IST leaderboard flush not set up (`@nestjs/schedule`).

### Commands the human still needs to run locally
> ⚠️ All `npm`/migration commands must run from inside `backend/` (that's where `package.json` and `.env.development` live). Supabase/Docker can run from anywhere.
```bash
cd backend
npx supabase init && npx supabase start          # Postgres on :54322
docker run -d --name og-duo-redis -p 63799:6379 redis:7-alpine
npm run migration:generate                        # first migration from User entity
npm run migration:run
npm run start:dev                                 # Fastify API on 0.0.0.0:3000
```

### Update (same day) — Monorepo restructure
- Moved the **entire NestJS project into `backend/`** to prepare for a future `frontend/` in the same root (monorepo layout).
- Root folder now holds only project-wide docs (`journey.md`, `ogduomvpfeatures.txt`); reserved for `frontend/` next.
- New layout:
  ```
  D:\OG Duo\
  ├── journey.md                 # this log (repo-wide)
  ├── ogduomvpfeatures.txt       # MVP spec (repo-wide)
  ├── backend/                   # NestJS API (all code, config, deps here)
  │   ├── package.json
  │   ├── .env.development
  │   └── src/ ...
  └── frontend/                  # (not created yet)
  ```
- Re-verified: `npm run build` from `backend/` → **exit 0**. No code changes needed (all paths were relative).

### Update (same day) — Auth domain implemented & runtime-verified ✅
Fully fleshed out `src/modules/auth/` (Fastify-native, no Express decorators).

**New dependency:** `@nestjs/jwt@^11` installed (signs the access tokens).

**Files created:**
- `redis/redis.module.ts` + `redis/redis.constants.ts` — global singleton ioredis client under token `REDIS_CLIENT` (graceful `quit()` on shutdown).
- `modules/auth/auth.types.ts` — shared typed contracts (`JwtAccessPayload`, `AuthenticatedUser`, `AuthTokens`, `UserProfile`, `AuthResponse`).
- `modules/auth/dto/google-login.dto.ts` — `GoogleLoginDto` (`@IsJWT`, length-capped `idToken`).
- `modules/auth/google-auth.service.ts` — verifies Google ID tokens via `google-auth-library`; **caches Google federated signing certs in Redis** (key `auth:google:federated-certs`, TTL from cache-control max-age, 1h cap); strict find-or-create on unique `googleSub` with unique-violation race handling.
- `modules/auth/token.service.ts` — signs 15-min JWT access token; generates 64-char (base64url, 48 bytes) refresh token stored in Redis under `auth:refresh:<uuid>` with 30-day TTL; includes rotate/revoke helpers.
- `modules/auth/strategies/jwt.strategy.ts` — passport-jwt, Bearer extraction, stateless `validate()` (no DB hit).
- `modules/auth/guards/jwt-auth.guard.ts` — `AuthGuard('jwt')` registered **globally via APP_GUARD** (secure-by-default).
- `modules/auth/decorators/public.decorator.ts` (`@Public()`) + `current-user.decorator.ts` (`@CurrentUser()`, Fastify-native, no `@Req`).
- `modules/auth/auth.controller.ts` — `POST /v1/auth/google` (public) + `GET /v1/auth/me` (protected).

**Wiring changes:** `auth.module.ts` (JwtModule.registerAsync + providers + global guard), `app.module.ts` (imports RedisModule), `main.ts` (URI versioning → `/v1` prefix).

**Bugs caught by compiling/running (not just writing):**
1. `isolatedModules`+`emitDecoratorMetadata` → types in decorated signatures must be `import type`.
2. `@nestjs/jwt` `expiresIn` is the branded `ms` string type, not plain `string` → asserted template shape.
3. Discovered **port 3000 is occupied by an unrelated Express server** on this machine → verified my app on 3001 instead (left the other process alone).

**Verified live (against real Postgres + Redis):**
- App boots, all modules init, Redis connects, routes mapped (`/v1/auth/google`, `/v1/auth/me`).
- `GET /v1/auth/me` no token → **401** (global guard).
- `POST /v1/auth/google` empty/bad/extra-field body → **400** (DTO validation + whitelist).
- `POST /v1/auth/google` fake JWT → **401** (full Google-verify path ran).
- Redis cert cache confirmed written (real Google `kid`s, TTL ~3581s).

### Update (2026-06-28) — Fixed `supabase_vector_backend` crash-loop ✅
- **Symptom:** `supabase_vector_backend` (Supabase's Vector log-collector) was endlessly Restarting.
- **Root cause:** it's configured with `DOCKER_HOST=http://host.docker.internal:2375` (no `/var/run/docker.sock` mount), but Docker Desktop's "Expose daemon on tcp://localhost:2375" is off by default → Vector's `docker_logs` source gets `NetworkUnreachable` → its only source fails → Vector exits → `unless-stopped` policy restarts it = crash loop. The vector + analytics (logflare) containers ONLY power the Studio "Logs" UI; they have zero effect on the DB/Redis/app.
- **Fix:** set `[analytics] enabled = false` in `backend/supabase/config.toml`, then `supabase stop && supabase start`. Vector + analytics containers no longer spawn.
- **Verified:** vector container GONE; 0 containers restarting; all remaining supabase containers healthy; DB reachable with all 3 migrations + 5 tables intact (data persisted across restart via the docker volume); Redis PONG; **full e2e suite still 9/49 green**. Stable after 30s.
- If you ever need the Studio Logs tab back: either re-enable analytics AND turn on Docker Desktop → Settings → General → "Expose daemon on tcp://localhost:2375 without TLS" (security trade-off), or leave it off (recommended for dev).

> ℹ️ Note for next session: **:3000 can clash with another project** — `D:\lms-multitenant\ai-server` (`ts-node src/server.ts`, Express) sometimes holds it. It was freed and OG Duo was verified on :3000 successfully. If :3000 is busy, stop that server or run OG Duo via `PORT=...`.

### Update (same day) — Migration applied + full E2E verified on :3000 ✅
- `npm run migration:generate` → `1782589646644-Migration.ts`; `npm run migration:run` → **executed successfully**.
- Confirmed in Postgres: `public.users` table with all 7 columns + unique indexes on `googleSub` and `email`; `migrations` tracking table present. (uuid-ossp extension auto-created by the migration.)
- Booted OG Duo on **:3000** (Redis connected, app started) and ran end-to-end auth checks:
  - `GET /v1/auth/me` with a valid Bearer access token → **200** returning the principal `{id,email,name}` — proves the whole JWT chain (passport strategy → global guard → `@CurrentUser` → controller).
  - tampered token → 401 · no token → 401 · fake Google id token → 401.
- Verification instance was stopped afterwards (no orphan process left on :3000). Run locally with `npm run start:dev`.

**Current runnable state:** backend builds (exit 0), boots on :3000, DB schema materialized, auth fully working end-to-end. A *real* Google login now only needs a real `GOOGLE_CLIENT_ID` + a client-issued Google ID token.

### Update (same day) — Option A: Auth lifecycle completed + Option B: Duo data fabric ✅

**Option A — Auth lifecycle (refresh + logout):**
- `TokenService` reworked: refresh tokens now have BOTH a forward key (`auth:refresh:<userId>`) and a reverse lookup (`auth:refresh:lookup:<token>`), enabling `/refresh` to accept only the opaque token. Single-use **rotation** + **reuse detection** (a replayed/rotated token burns the whole session). Added `consumeRefreshToken()`; hardened `revokeRefreshToken()` to drop both keys.
- New `auth.service.ts` orchestrates login / refresh / logout (controller is now thin).
- New `dto/refresh-token.dto.ts` (64-char base64url, length+charset validated).
- `auth.controller.ts` new routes: `POST /v1/auth/refresh` (public), `POST /v1/auth/logout` (protected, returns `{success:true}`).
- `auth.module.ts` registers/exports `AuthService`.
- **Verified E2E (real Postgres + Redis), 12/12 assertions:** valid refresh → 200 + rotated pair + profile; reusing consumed token → 401; refresh with rotated token → 200; logout → 200; refresh after logout → 401; both Redis keys evicted.

**Option B — Duo relationship entity + migration:**
- New `modules/duo/entities/duo.entity.ts` — `duos` table: `userOneId`, `userTwoId`, `synergyScore` (double precision, default 0), `streakCount` (int, default 0), `lastInteractionTimestamp` (timestamptz, default now()), timestamps.
- **Canonical-pair invariant** (undirected bond stored once): `CHECK ("userOneId" < "userTwoId")` blocks self-pairs AND reversed dupes; `UNIQUE (userOneId, userTwoId)` blocks duplicates → pair-existence check is a single sub-ms index probe. Per-user indexes `IDX_duos_user_one/two`. FK to `users` with `ON DELETE CASCADE`.
- `duo.module.ts` registers the Duo repository (TypeOrmModule.forFeature) and re-exports it.
- Migration `1782590341521-Migration.ts` generated + run successfully.
- **Verified against live Postgres, 9/9 assertions:** schema/columns/indexes/constraints present; valid canonical insert OK; defaults applied; duplicate → 23505; reversed pair → 23514; self-pair → 23514; unknown user → 23503 (FK); cascade delete removes the bond.

> ⚠️ **Convention for next session:** the app MUST always write the lexicographically smaller user UUID as `userOneId` (the DB CHECK enforces it). A `DuoService.createBond(a,b)` should sort the two ids before insert.

**Two migrations now applied:** `1782589646644` (users), `1782590341521` (duos).

### Update (same day) — Duo service layer (A) + Realtime WebSocket backbone (B) ✅

**Option A — Duo core logic & service layer:**
- `duo.service.ts` — `createBond` (sorts the two UUIDs into canonical order so the DB CHECK is always satisfied; idempotent; maps 23505→existing, 23503→404), `getActiveDuos`, `getDuoSpace` (member-scoped, 403 for non-members).
- `@OnEvent('duo.synergy.award')` handler → `applySynergyPoints` in a **pessimistic-write transaction**; streak rule: ≥48h gap resets to 1, ≥24h continues (+1), <24h unchanged.
- `duo.controller.ts` — `POST /v1/duos/bond`, `GET /v1/duos`, `GET /v1/duos/:id` (all behind the global JWT guard; actor from `@CurrentUser`).
- New: `dto/create-bond.dto.ts` (`@IsUUID('4') partnerId`), `duo.types.ts` (DuoSpace/DuoPartner), `events/synergy.events.ts` (event contract `DUO_SYNERGY_AWARD`).
- **Verified E2E, 26/26:** 17 HTTP endpoint assertions (canonical order, idempotency, reversed-view partner, self/unknown/invalid rejection, 403/401) + 9 synergy-event assertions (score accrual + all streak branches via the real EventEmitter2).

**Option B — Realtime WebSocket infrastructure:**
- Installed `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io` (+ `socket.io-client` dev). `IoAdapter` wired in `main.ts` (works over Fastify).
- `realtime.gateway.ts` — global Socket.IO gateway: **authenticated handshake** (verifies JWT access token from handshake auth/header/query, pins principal to `socket.data`, disconnects on failure); `duo:join`/`duo:leave` with DuoService **membership check** → `duo_room_<uuid>`; `spark:message` + `lounge:sync` relays (room-membership gated, ephemeral); `emitToDuo()` for server-originated fan-out.
- `WsAuthGuard` (defense-in-depth on message handlers) + gateway-level `ValidationPipe` with a **`WsException` exceptionFactory** (validation errors surface as structured WS events, not 500s).
- `AuthModule` now re-exports `JwtModule`/`PassportModule`; `RealtimeModule` imports `AuthModule` + `DuoModule`; `RealtimeModule` added to `AppModule`.
- **Verified E2E, 9/9** (real socket.io-client ↔ live gateway): authed connect; unauthed disconnect; member join ack; non-member rejected; A→B Spark relay; A→B Lounge sync relay; relay-before-join rejected; invalid-UUID payload → "duoId must be a UUID"; extra field → "property evil should not exist".

**Bugs/gaps caught by running (not just compiling):**
1. `@OnEvent`/`@SubscribeMessage` decorated signatures needed `import type` for their payload types (isolatedModules rule) — same class of fix as before.
2. `@IsUUID('4')` correctly rejected my non-v4 test UUIDs (test-data bug, DTO was right).
3. The **global `ValidationPipe` does NOT apply to WS payloads** → bound a gateway-level pipe; then its default `BadRequestException` serialized as "Internal server error" over WS → added a `WsException` exceptionFactory for clean messages.

**Dependencies added this session:** `@nestjs/jwt` (earlier), `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io`, `socket.io-client` (dev).

### Update (same day) — YouTube Lounge + Synergy trigger (A) + Leaderboards & 5AM IST flush (B) ✅

**Option A — Lounge module & first Synergy trigger:**
- `lounge.service.ts` — co-watch sessions held in Redis; `@OnEvent('realtime.lounge.sync')` feeds an **atomic Lua accumulator** (accrues elapsed time only while previous state was `play`, caps per-sync delta at 60s, advances milestone counter — concurrency-safe). Every 300s of continuous watch → emits `duo.synergy.award` (+10) and `emitToDuo('lounge:milestone')`.
- `lounge.controller.ts` — `PUT/GET/DELETE /v1/lounge/:duoId/session` (member-scoped).
- Gateway hook: `realtime.gateway.ts` `lounge:sync` now also publishes `LOUNGE_SYNC` on the bus (new `realtime/realtime.events.ts`) — decoupled, no Lounge↔Realtime cycle.
- **Verified E2E, 21/21:** 13 controller/WS-wiring (incl. a WS `lounge:sync` creating the Redis session) + 8 synergy (milestone accrual, 2 milestones, gap-cap, pause-excluded).

**Option B — Aggregated leaderboards & 5:00 AM IST flush:**
- Installed `@nestjs/schedule@6`; `ScheduleModule.forRoot()` in AppModule.
- Entities: `LeaderboardSnapshot` (historical top-100, no FK) + `LeaderboardLog` (raw intra-day, no FK). Migration `1782593119316` generated + run.
- `leaderboard.service.ts` — `@OnEvent('duo.synergy.award')` → ZINCRBY daily+weekly ZSETs + append raw log; `getDailyTop/getWeeklyTop` (ZREVRANGE + member-name resolution); `@Cron('0 5 * * *', { timeZone: 'Asia/Kolkata' })` → `flushDailyLeaderboard()` = snapshot top-100 into `leaderboard_snapshots`, **TRUNCATE** raw logs, then `DEL` daily ZSET (Redis cleared only AFTER the DB tx commits). `leaderboard.controller.ts` — `GET /v1/leaderboard/daily|weekly`.
- **Verified E2E, 15/15:** ZSET tracking, correct rank order + member names, **cron job registered**, flush snapshots 3, wipes logs to 0, clears daily ZSET, preserves weekly.

**Infra hiccup handled:** mid-session the local Supabase/Docker stack restarted; Redis recovered but the **Postgres host port (54322) mapping went stale** (connections reset though the DB was healthy internally). Diagnosed via `docker logs` + internal `psql`, fixed with a targeted `docker restart supabase_db_backend`. Not a code issue.

**Three migrations now applied:** `1782589646644` (users), `1782590341521` (duos), `1782593119316` (leaderboard_snapshots + leaderboard_logs).
**Deps added:** `@nestjs/schedule`.

> Full app boots clean: Duo/Lounge/Leaderboard controllers mapped, Realtime gateway up, 5AM cron scheduled. Session test total: **62/62** assertions across both options + earlier work.

### Update (same day) — Synergy time-decay cron + Duo Beacons module ✅

**1. Synergy time-decay engine — `modules/duo/tasks/decay.task.ts`:**
- `SynergyDecayTask` with `@Cron('0 3 * * *', { timeZone: 'Asia/Kolkata' })` (name `synergy-decay`), registered in DuoModule.
- `decayIdleDuos()` is ONE set-based query-builder UPDATE (no rows loaded into Node): `synergyScore = GREATEST("synergyScore" * 0.95, 0)`, `streakCount = 0`, `updatedAt = now()` WHERE `lastInteractionTimestamp < now() - interval '24 hours'`. Cutoff uses the DB clock.
- **Verified 11/11:** idle 100→95 & streak 7→0; recent untouched; score floored at 0 (and stays 0 on re-run); 2→1.9; cron registered; affected-count correct.

**2. Duo Beacons — `modules/beacons/`:**
- **No DB entity** — quota tracked entirely in Redis (`beacon:limit:<sender>:<partner>`), per the disk-saving directive.
- `beacons.service.ts` — atomic **Lua check-and-increment** (cap 5; sets `EXPIREAT` to the next 5:00 AM IST on the first hit, computed via fixed +05:30 offset). On success: emit `duo.synergy.award` (+5) and `RealtimeGateway.emitToUser(partner, 'beacon:received', …)`. Errors: self→400, not-bonded→404, over-cap→**429** (`HttpException(TOO_MANY_REQUESTS)`).
- `beacons.controller.ts` — `POST /v1/beacons/send` (global JWT guard; sender from `@CurrentUser`, `partnerId` UUIDv4 DTO).
- Gateway additions: sockets auto-join a per-user room (`user_<id>`) on connect; new `emitToUser()`. New `DuoService.getBond(a,b)` (canonical-pair lookup).
- **Verified 18/18:** realtime push to partner; remaining countdown 4→0; 6th → **429**; Redis counter=5 with TTL≈time-to-5AM-IST; synergy +25; self→400/non-bonded→404/no-token→401/invalid→400; **concurrency burst of 10 → exactly 5×200 / 5×429, counter capped at 5** (atomic Lua holds under race).

> No new migration (Beacons is Redis-only; decay updates the existing `duos` table). App boots clean with `synergy-decay` (3 AM) and `daily-leaderboard-flush` (5 AM) crons both scheduled. This round: **29/29** assertions.

### Update (same day) — Audio Orbit cross-listening (A) + Weekly leaderboard rollover (B) ✅

**A. Audio Orbit — `modules/audio-orbit/`:**
- `audio-orbit.service.ts` — `POST`-driven session registration; **Odesli (Songlink) translation** (`api.song.link`) resolving Spotify↔Apple↔YouTube links, **cached in Redis** (7d) to respect rate limits; **graceful degradation** to source-only (`resolved:false`) on any network/HTTP failure so a session never hard-fails. Broadcasts `orbit:track` to the duo room.
- `audio-orbit.controller.ts` — `POST /v1/audio-orbit/session` (201), `GET /v1/audio-orbit/:duoId/session` (member-scoped).
- Gateway: new `orbit:heartbeat` relay (`OrbitHeartbeatDto` {duoId, positionMs, isPlaying}) — lightweight playback coordinate frames to the co-listener.
- **Verified E2E, 16/16 (LIVE Odesli):** resolved "Never Gonna Give You Up / Rick Astley" with real spotifyUrl + title; partner received `orbit:track`; Odesli cache populated; GET; non-member→403; non-music URL→400; no-token→401; **bogus id degraded to `resolved:false` (no 500)**; `orbit:heartbeat` A→B relay.

**B. Weekly leaderboard rollover — `leaderboard.service.ts`:**
- `flushWeeklyLeaderboard()` mirrors the daily pipeline (snapshot top-100 → DB tx → clear ZSET only after commit) but for the weekly ZSET, with `periodType='weekly'` and an **ISO-week** `periodKey` (`YYYY-Www`). Refactored shared `buildSnapshotRows()` helper.
- `@Cron('30 5 * * 1', { timeZone: 'Asia/Kolkata' })` (`weekly-leaderboard-flush`) — Monday 05:30 IST, off-peak, staggered 30 min after the daily flush.
- **Verified E2E, 13/13:** ISO week key `2026-W26`; ranked weekly snapshot rows; weekly ZSET cleared; **daily ZSET preserved** (weekly flush must not touch it); cron registered.

> Three crons now scheduled: `synergy-decay` (3 AM), `daily-leaderboard-flush` (5 AM), `weekly-leaderboard-flush` (Mon 5:30 AM) — all Asia/Kolkata. App boots clean; all controllers mapped. This round: **29/29** assertions. **Every MVP feature slice now exists.**

### Update (same day) — Audio Orbit synergy trigger + Spark Chat module ✅

**Q answered — no music API keys needed.** Audio Orbit uses **Odesli (`api.song.link`), which is keyless** for low volume; the MVP never proxies audio or controls playback (just resolves links + deep-links the native app). Only `GOOGLE_CLIENT_ID` is required (still a placeholder). An Odesli API key is optional, only for higher rate limits later (the Redis cache already absorbs most calls).

**A1. Audio Orbit synergy trigger:**
- Gateway now publishes `realtime.orbit.heartbeat` (new `ORBIT_HEARTBEAT` event) on each `orbit:heartbeat`.
- `AudioOrbitService` `@OnEvent(ORBIT_HEARTBEAT)` runs an **atomic Lua accumulator** (`orbit:listen:<duoId>`): accrues only while playing, caps per-beat delta at 30s; every 300s of continuous co-listening emits `duo.synergy.award` (+10) + `orbit:milestone` room push. (Mirrors the Lounge engine.)
- **Verified 6/6:** 300s → +10 synergy; pause excludes accrual; gap capped at 30s.

**A2. Spark Chat module — `modules/spark/`:**
- Extracted the `spark:*` relays out of RealtimeGateway into a **dedicated `SparkGateway`** (second gateway on the same Socket.IO namespace) + `spark.module.ts` + `spark/dto/spark.dto.ts`. Added `spark:typing` indicator alongside `spark:message`. Its own `ValidationPipe` (WsException factory). Auth + rooms are still established by RealtimeGateway on connect; SparkGateway reads `socket.data.user` and room membership.
- Removed the spark handler/DTO from RealtimeGateway (cleaned now-unused imports).
- **Verified 8/8 (two gateways coexisting):** RealtimeGateway `duo:join` + `orbit:heartbeat` still work; SparkGateway `spark:message` + `spark:typing` relay; validation (missing text) + room-guard rejections fire. Boot log confirms both gateways register their handlers.

> This round: **14/14**. All MVP slices implemented AND every cross-cutting trigger wired (Lounge, Beacons, and now Audio Orbit all feed the Synergy engine).

### Update (same day) — tsconfig fix + committed Jest e2e suite ✅

**tsconfig:** the IDE's newer TS service flagged `backend/tsconfig.json` — added explicit `"rootDir": "./src"` and removed deprecated/unused `baseUrl`. Build still green. (Phantom errors on a root-level `tsconfig.json`/`src` were stale IDE cache from before the monorepo move — those paths don't exist; a window reload clears them.)

**Audit performed (entities/relations/wiring):** **zero schema drift** (`migration:generate` → "No changes"); all 3 migrations applied; tables `users`/`duos`/`leaderboard_snapshots`/`leaderboard_logs`. Only `Duo` has FK relations (→`users` ×2, cascade) — by design; Lounge/Spark/Orbit/Beacons are Redis-only (no entities). Synergy event graph fully connected: 3 emitters (Lounge, Orbit, Beacons) → 2 consumers (DuoService, LeaderboardService); 3 crons registered.

**Committed e2e suite — `backend/test/`:**
- Harness: `helpers/app.ts` boots the real Fastify app + IoAdapter + versioning + ValidationPipe (mirrors `main.ts`, listens on a port so HTTP **and** WS are exercised); `helpers/fixtures.ts` (pg/redis/jwt/ws helpers, `@e2e.test` cleanup marker). `jest-e2e.json` (`maxWorkers:1`, `forceExit`) + `tsconfig.e2e.json` (commonjs for ts-jest) + `setup-env.ts` (loads `.env.development`).
- **8 spec files, 46 tests, all passing**, against live Postgres + Redis: `auth` (6), `duos` (10), `lounge` (6 incl. synergy milestone), `beacons` (6 incl. 429 + concurrency burst), `audio-orbit` (5, Odesli cache-seeded so it's offline-deterministic), `leaderboard` (4 incl. daily+weekly flush), `synergy-decay` (3), `realtime` (6 WS incl. Spark).
- `tsc --noEmit` on the suite is clean; added `@types/pg`; `passWithNoTests` so `npm test` (no unit specs yet) doesn't error.
- Run with **`npm run test:e2e`** (requires Supabase + Redis up).

> The MVP backend is now feature-complete **and regression-protected**. Remaining = real `GOOGLE_CLIENT_ID` + prod hardening + deploy, then frontend.

### Update (same day) — Rate limiting + health endpoint ✅

- **Rate limiting:** installed `@nestjs/throttler@6`; `ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }])` + global `ThrottlerGuard` via `APP_GUARD` (coexists with the JWT guard). 100 req/60s per IP per route → 429 on exceed. (In-memory storage per instance; note added to swap to Redis-backed storage for horizontal scale.)
- **Health endpoint:** `modules/health/` — `GET /health` (VERSION_NEUTRAL → no `/v1` prefix; `@Public()` + `@SkipThrottle()`), pings DB (`SELECT 1`) + Redis (`PING`), returns `{status,db,redis,uptimeSeconds,timestamp}` (200) or 503 if a dependency is down.
- **CORS unchanged** — stays allow-all (`origin: true`) per request.
- **Verified:** live `GET /health` → 200 `{status:ok,db:up,redis:up,...}`; `/v1/health` → 404 (correctly root-only). E2e suite now **9 suites / 49 tests** (added `health.e2e-spec.ts`: health report + health-not-throttled + 100/min cap returns 429s).
- **Build footgun fixed:** removed `incremental` from `tsconfig.json` — it conflicted with `deleteOutDir` (the `.tsbuildinfo` lived outside `dist`, so after `deleteOutDir` wiped `dist`, tsc skipped re-emitting `dist/main.js`). Repeated `npm run build` now reliably emits `main.js`.

---

## Product context (MVP feature scope — for planning reference)
- **Duo Core Spaces** — split-screen interface for pairs of friends.
- **YouTube Lounge** — real-time synced co-watching via YouTube iFrame API over WebSockets (zero server bandwidth).
- **Spark Chat** — ephemeral in-memory/WebSocket chat, auto-deletes on session close (no DB storage).
- **Duo Beacons** — max 5 contextual pings/user/day (anti-spam + retention).
- **Synergy Streak Widget** — time-decayed relationship score, drops if no interaction in 24h.
- **Audio Orbit** — cross-platform music co-listening via Odesli/Songlink metadata + deep links (no raw audio proxying).
- **Aggregated Duo Leaderboards** — daily/weekly cumulative pair synergy ranks; 5:00 AM IST flush snapshots top-100 pairs into `leaderboard_snapshots` and wipes raw intra-day logs (zero-cost footprint).

---

<!-- Append new dated sections above this line as work progresses. -->
