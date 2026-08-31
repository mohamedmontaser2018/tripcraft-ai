# TripCraft AI

An AI trip-planning agent that uses real OpenAI function-calling to plan a
day-by-day itinerary — geocoding the destination and searching for real
points of interest via free OpenStreetMap APIs — and persists **every step
it takes** to Postgres so the run can be audited afterwards, not just its
final answer.

## The interesting design decision: an auditable trace, not a chatbot reply

Most "AI agent" demos are a chat loop with a hidden trail: the model calls
some tools behind the scenes and you get a paragraph of prose back. That's
fine for a toy, but it's not something you could put in front of a user who
needs to trust the output, debug a bad answer, or prove what actually
happened.

TripCraft AI treats every agent run as a **workflow**, not a conversation.
The orchestration loop (`backend/src/agent/orchestrator.js`) writes one row
to `workflow_steps` for every tool call the model makes — the exact
arguments it sent, the exact result that came back, a timestamp, and a
strict sequence number — *as each step happens*, not after the fact.
`GET /api/trips/:id/steps` replays that trace exactly. If a run fails
partway through (a tool errors, the model gives up without finalizing, an
unknown tool name shows up, the loop exceeds its iteration budget), that
failure is written to `workflow_runs.status = 'failed'` with a specific
`error` message and the run's steps up to that point are still there — the
run never just vanishes or gets treated as "still pending."

This is also why the final itinerary isn't a straight pass-through of
whatever the model wrote. `backend/src/agent/itineraryAssembly.js` cross-
references every place name in the model's proposed itinerary against the
*real* places that were actually returned by `search_nearby_places` earlier
in that same run, and tags each itinerary item `verified: true/false`
accordingly (with real coordinates attached when verified). A model that
hallucinates a restaurant that was never searched for gets caught, visibly,
in the output — the frontend renders an "unverified" badge on it. Grounding
the final answer in the tool-call trace, rather than trusting the model's
prose, is what turns "an LLM said this" into something closer to "the
system found this."

That auditability is also what makes the orchestration logic cheap to test
thoroughly: `getNextMessage` (what the model decides to do) and the tool
registry (what a tool call actually does) are both injected dependencies,
so `backend/src/tests/orchestrator.test.js` drives the exact control flow —
multi-step loops, mid-run tool failures, unknown-tool handling, runaway-
loop protection — with scripted, free, deterministic fakes. The real OpenAI
calls are reserved for a small, clearly-separated e2e suite.

## Architecture

```
                        ┌─────────────────────────┐
  React frontend  ───▶  │  Express API (JWT auth) │
  (trip form,           └───────────┬─────────────┘
   trace viewer)                    │
                                     ▼
                         agent orchestration loop
                         (backend/src/agent/orchestrator.js)
                                     │
                  ┌──────────────────┼──────────────────┐
                  ▼                  ▼                   ▼
           OpenAI (function-  geocode_place       search_nearby_places
           calling decision)  → Nominatim          → Overpass API
                  │                  │                   │
                  └────────────┬─────┴───────────────────┘
                                ▼
                    workflow_runs / workflow_steps (Postgres)
                       — the full, queryable audit trail
```

**The agent loop** (`runTripAgent`): given a natural-language trip request,
it repeatedly asks the model what to do next. The model can call
`geocode_place` (resolves a place name to coordinates via Nominatim),
`search_nearby_places` (finds real POIs near a coordinate via Overpass,
filtered to categories like `historic`, `museum`, `restaurant`, `cafe`,
`park`, `viewpoint`, `attraction`, `shopping`), any number of times in any
order — this is a genuine loop, not a fixed 3-call script — until it calls
the terminal `finalize_itinerary` tool with a structured day-by-day plan.
Every call in between is persisted before the loop continues.

**Decision provider seam**: `backend/src/agent/decisionProvider.js` defines
what "decide the next step" means as a plain async function
`(messages, toolDefs) => assistantMessage`. In production that's a real
`openai.chat.completions.create` call (`createLiveDecisionProvider`). In
tests it's a hand-scripted sequence (`createScriptedDecisionProvider`) —
same orchestrator code path, no network, no cost.

**Tool registry seam**: `backend/src/agent/toolRegistry.js` wires the real
Nominatim/Overpass implementations (`backend/src/agent/tools.js`) into
OpenAI function schemas plus an `execute`/`terminal` descriptor per tool.
Tests inject a fake registry (`backend/src/tests/fakeToolRegistry.js`) with
the same shape.

## Stack

- **Backend**: Node.js + Express, `pg` (Postgres), `openai` SDK, JWT auth
  (`jsonwebtoken` + `bcryptjs`)
- **Frontend**: React + Vite (no router/state library — deliberately small)
- **Database**: PostgreSQL — `users`, `workflow_runs`, `workflow_steps`
- **External APIs**: OpenAI (`gpt-4o-mini` by default — cheap and reliable
  enough for function-calling), OpenStreetMap Nominatim (geocoding) and
  Overpass (POI search) — both free and keyless

## Request lifecycle: synchronous by design

`POST /api/trips` runs the entire agent loop inline and returns the
finished (or failed) run in the response. A run is a handful of real HTTP
calls (Nominatim, Overpass, 2–4 OpenAI round-trips) — typically a few
seconds, occasionally more if Overpass is under load (the tool retries
transient 429/502/503/504s automatically). For a portfolio-scale app this
keeps the API dead simple; a polling design (`POST` returns a run id
immediately, client polls `GET /api/trips/:id`) would be the natural next
step if this needed to scale past a synchronous HTTP timeout.

## Setup

### 1. Database (PostgreSQL)

Create a dedicated user and two databases (dev + test):

```sql
CREATE ROLE tripcraft WITH LOGIN CREATEDB PASSWORD 'your-own-password';
CREATE DATABASE tripcraft OWNER tripcraft;
CREATE DATABASE tripcraft_test OWNER tripcraft;
```

### 2. Backend

```bash
cd backend
npm install
cp .env.example .env
# edit .env: set DATABASE_URL / TEST_DATABASE_URL to match the role/password
# above, set JWT_SECRET to a long random string, and set OPENAI_API_KEY to
# your own key (never commit the real value — it's read from the
# environment/​.env only, and .env is gitignored).
npm run migrate                      # applies db/migrations/*.sql to DATABASE_URL
NODE_ENV=test npm run migrate        # applies them to TEST_DATABASE_URL too
npm start                            # boots the API (default port 4000)
```

### 3. Frontend

```bash
cd frontend
npm install
npm run dev      # dev server on :5173, proxies /api to the backend
# or: npm run build && npm run preview
```

## Tests

Three tiers, run separately so cost stays controlled:

```bash
cd backend
npm test          # orchestration (scripted, free) + real Nominatim/Overpass calls
npm run test:e2e  # a small number of real OpenAI-backed end-to-end tests (costs money)
```

- `src/tests/itineraryAssembly.test.js` — pure logic (place-matching,
  verification, meta counts), no I/O at all.
- `src/tests/orchestrator.test.js` — the agent loop against a real Postgres
  test database, with a **scripted** decision provider and a **fake** tool
  registry: multi-step happy path, mid-run tool failure, an unknown tool
  name, the model giving up without finalizing, max-iteration protection,
  and run/step isolation across concurrent runs. Fully deterministic, zero
  network calls, zero cost.
- `src/tests/routes.test.js` — the HTTP layer (JWT auth, ownership checks,
  response shapes) via `supertest`, same scripted/fake seam.
- `src/tests/tools.test.js` — **real** calls to Nominatim and Overpass (no
  key required): geocoding a well-known city lands in a sane bounding box,
  searching near the Colosseum returns real named places, an obscure
  category far from anything returns zero results rather than erroring, and
  Overpass's occasional transient 5xx/429s are retried.
- `src/tests/e2e/agent.e2e.test.js` — a small number of tests that make
  **real OpenAI calls** (one real agent run is reused across two
  assertions to keep cost down, plus one more real run through the actual
  HTTP API). Never run as part of `npm test`; run explicitly and sparingly
  via `npm run test:e2e`.

## Security notes

- The OpenAI key is read only from `process.env.OPENAI_API_KEY` at
  runtime — it is never logged, never echoed in a response, and never
  hardcoded anywhere in the codebase.
- `.env` (and any `.env.*.local`) is gitignored; only `.env.example`
  (with placeholder values) is committed.
- Passwords are hashed with bcrypt; trip data is scoped per-user and
  enforced at the query level (`getRunForUser` filters by `user_id`, so
  one user can't fetch another's trip by guessing an id).
