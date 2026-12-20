# IncidentIQ

AI-assisted incident triage and post-mortems for on-call engineers, built with the MERN stack.

When production breaks, monitoring tools (Grafana, Prometheus Alertmanager, Datadog…) send dozens of alerts within minutes. The on-call engineer has to work out which alerts belong together, what is actually wrong, and where to start. Afterwards someone has to write the post-mortem, and its action items often get forgotten.

IncidentIQ handles that loop:

1. **Receives alerts** on a webhook, **removes duplicates** and **groups related alerts into one incident** using plain, predictable rules.
2. **AI triage** writes a short summary, the likely cause and the first steps to check. It uses free models on OpenRouter and falls back to built-in rules when no key is set or the model fails.
3. The engineer **acknowledges**, adds notes and **resolves**. Every step goes on a timeline.
4. After resolving, IncidentIQ **drafts a blameless post-mortem** (AI or template). The timings in it are always computed from the incident record, never written by the AI. Action items get owners and due dates and are tracked on the dashboard.

A built-in **outage simulator** stands in for a real monitoring tool, so the whole flow can be demonstrated without Grafana or Datadog.

> Screenshots: see [Screenshots](#screenshots).

---

## Features

| Area | What it does |
|---|---|
| Alert ingestion | `POST /api/webhooks/alerts` accepts a single alert, a batch (up to 100) or a Prometheus Alertmanager / Grafana payload. Protected by a shared secret (`X-Webhook-Secret`, compared in constant time) and rate-limited. |
| De-duplication | Each alert gets a fingerprint (`service + alertname + instance`, or the sender's own). A repeat of a firing alert only bumps its counter. |
| Grouping | Alerts with the same `group` label (or service) join the active incident for that group. Severity is raised to the worst alert. A group that fires again within 30 minutes of resolving **reopens** the incident instead of creating a new one. |
| Concurrency safety | Partial unique indexes (one firing alert per fingerprint, one active incident per group) plus atomic updates, so parallel webhook calls never create duplicates (covered by tests). |
| Incident lifecycle | open → acknowledged → resolved, plus reopen. Invalid transitions return `409` with the allowed states. Resolve requires a note. Notes and severity edits go on the timeline. |
| AI triage | Runs automatically once an alert storm settles (debounced), or on demand. Output is validated with Zod; anything malformed falls back to rules. Shows its source (AI model or rule-based), confidence, a "stale" flag when new alerts arrive, and helpful / not helpful feedback. |
| Post-mortems | Draft from AI or template, edit, publish (summary, impact and root cause required). Regenerating keeps completed action items. Download any post-mortem as a Markdown file. |
| Action items | Title, owner, due date (not in the past), done/undone, delete. Overdue items are flagged on the dashboard. |
| Dashboard | Active incidents, MTTA, MTTR, noise reduction (notifications → incidents), incidents per day by severity (chart + table view), noisiest alerts, open action items, AI triage stats. |
| Auth | Register / login with JWT, bcrypt password hashing, rate-limited auth routes plus a general API rate limit, configurable bcrypt cost, the same error for unknown email and wrong password. |
| Simulator | Three scenarios (database overload, bad deploy, disk full) that send realistic alert storms over ~12 seconds, plus a "recover" signal. |

## Tech stack

- **MongoDB Atlas** with **Mongoose 9**
- **Express 5** (Node 20+), **Zod 4** validation, helmet, CORS, express-rate-limit, JWT, bcryptjs
- **React 19** + **Vite 8**, React Router, Recharts (dashboard only, lazy-loaded)
- **AI**: [OpenRouter](https://openrouter.ai) free models via its OpenAI-compatible API (`google/gemma-4-31b-it:free`, falling back to `z-ai/glm-5.3:free` and `openrouter/free`)
- **Tests**: Node's built-in test runner + Supertest + mongodb-memory-server (API); Vitest + Testing Library (UI)

## Architecture

```mermaid
flowchart LR
  M[Monitoring tool<br/>or simulator] -- "POST /api/webhooks/alerts<br/>X-Webhook-Secret" --> W[Webhook route]
  W --> I[Ingestion service<br/>normalize · fingerprint<br/>dedupe · group · reopen]
  I --> DB[(MongoDB Atlas<br/>alerts · incidents<br/>post-mortems · users)]
  I -- incident events --> S[Triage scheduler<br/>debounced]
  S --> T{OpenRouter key set?}
  T -- yes --> OR[OpenRouter<br/>free models]
  T -- no / error --> R[Rule-based triage]
  OR --> DB
  R --> DB
  UI[React app] -- "REST + JWT<br/>(polls every 5 s)" --> API[Incidents · Post-mortems<br/>Dashboard API]
  API --> DB
```

```
server/src
  config/       env validation (Zod), DB connection
  models/       User, Alert, Incident, PostMortem, Counter
  validators/   Zod schemas for every request
  middleware/   validate, JWT auth, webhook secret, error handler
  services/     ingestion, incident lifecycle, AI client, triage (AI + rules),
                post-mortems, dashboard aggregations, simulator
  controllers/  thin HTTP layer
  routes/       /api/auth, /api/webhooks, /api/incidents, /api/dashboard, /api/simulator
  scripts/      seed.js (demo account + a week of history)
client/src
  api/          fetch wrapper (errors, token, 401 handling) and endpoints
  pages/        Auth, Queue, Incident, Post-mortem, Dashboard
  components/   triage card, timeline, alerts table, resolve dialog, chart…
```

Design choices worth calling out:

- **Grouping is deterministic, AI is advisory.** Code decides which alerts form an incident and computes every number; the AI only writes text, and the UI labels it as AI or rule-based.
- **Prompt-injection guard.** Alert text comes from outside the system, so it is wrapped in `<incident_data>` tags and the model is told not to follow instructions inside it. The output is schema-checked before it is saved.
- **Consistent error shape.** Every error is `{ "error": { "message", "details" } }`, and validation errors list each field, which the forms show inline.

## Getting started

### Prerequisites

- Node.js 20 or newer
- A MongoDB Atlas cluster (the free M0 tier is enough) and its connection string
- Optional: an OpenRouter API key (free). Without one, triage and post-mortems use the built-in rules.

### Setup

```bash
git clone https://github.com/AbhiramYad/incidentiq.git
cd incidentiq
npm run install:all
cp server/.env.example server/.env
```

Edit `server/.env`:

| Variable | Notes |
|---|---|
| `MONGODB_URI` | Atlas connection string, e.g. `mongodb+srv://<db-user>:<db-password>@<cluster>.mongodb.net/incidentiq?retryWrites=true&w=majority`. In Atlas, allow your IP under **Network Access**. |
| `JWT_SECRET` | At least 32 random characters: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `WEBHOOK_SECRET` | At least 16 characters; monitoring tools send it in `X-Webhook-Secret` |
| `BCRYPT_ROUNDS` | Password hashing cost, 10–14 (default 12; tests always use 4) |
| `OPENROUTER_API_KEY` | Optional. Create one at openrouter.ai → Keys |
| `AI_MODEL`, `AI_FALLBACK_MODELS` | Free models tried in order |
| `AUTO_TRIAGE`, `AI_TRIAGE_DELAY_MS` | Triage runs this long after the last related alert (default 8 s) |
| `REOPEN_WINDOW_MINUTES` | Re-firing within this window reopens the incident (default 30) |
| `ENABLE_SIMULATOR` | Shows the "Simulate an outage" panel (default true) |

### Run

```bash
npm run seed          # optional: demo user + a week of resolved incidents
npm run dev:server    # API on http://localhost:4000
npm run dev:client    # UI on http://localhost:5173
```

Sign in as `demo@incidentiq.dev` / `DemoPass123` (created by the seed), or register a new account.

### Demo walkthrough

1. On **Incidents**, pick a scenario and click **Fire alerts**. About 48 notifications arrive over ~12 seconds and the queue shows **one** incident.
2. Open it. After the storm settles, the **AI triage** card fills in with a summary, likely cause and first steps.
3. Click **Acknowledge**, add a note, then **Recover** in the simulator. The alerts clear and the page suggests resolving.
4. **Resolve** with a note, then **Generate post-mortem**. Edit it, add action items with owners and due dates, then **Publish**.
5. Open the **Dashboard** to see MTTA / MTTR, noise reduction and the open action items.

### Sending a real alert

```bash
curl -X POST http://localhost:4000/api/webhooks/alerts \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Secret: $WEBHOOK_SECRET" \
  -d '{"alertname":"HighCPU","service":"payments-db","severity":"critical","summary":"CPU at 97%"}'
```

Prometheus Alertmanager and Grafana's webhook contact point can send to the same URL; their `{ "alerts": [...] }` payload is understood as is.

## API overview

All routes are under `/api`. Everything except `health`, `auth/register`, `auth/login` and the webhook needs `Authorization: Bearer <token>`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | DB, AI and simulator status |
| POST | `/auth/register`, `/auth/login` · GET `/auth/me` | Accounts |
| POST | `/webhooks/alerts` | Ingest alerts (needs `X-Webhook-Secret`) |
| GET | `/incidents?status=&severity=&search=&page=&limit=` | Queue (search accepts `INC-12`) |
| GET / PATCH | `/incidents/:number` | Details with alerts / edit title or severity |
| POST | `/incidents/:number/acknowledge` · `/resolve` · `/reopen` · `/notes` | Lifecycle |
| POST | `/incidents/:number/triage` · `/triage/feedback` | Re-run triage, rate it |
| GET / POST / PATCH | `/incidents/:number/postmortem` | Read, generate (`{ regenerate }`), edit or publish |
| POST / PATCH / DELETE | `/incidents/:number/postmortem/action-items[/:itemId]` | Action items |
| GET | `/incidents/:number/postmortem/export` | Download the post-mortem as Markdown |
| GET | `/dashboard?days=7&tz=Asia/Kolkata` | Metrics |
| GET / POST | `/simulator/scenarios` · `/simulator/scenarios/:key/fire` · `/recover` | Demo scenarios |

## Testing

```bash
npm test   # runs the API suite, then the UI suite
```

- **API (84 tests)**, run against an in-memory MongoDB:
  - auth: validation, duplicates, case-insensitive login, bad or expired tokens
  - webhook: secret check, Alertmanager format, batch limits with per-index errors, de-duplication, grouping, reopen window, and **parallel requests not creating duplicates**
  - incident lifecycle and invalid transitions (409)
  - search and pagination
  - triage with a mocked OpenRouter: success, invalid JSON, timeout and rule fallback
  - post-mortem rules: resolved only, no duplicate, publish needs the required fields, past due dates rejected, regenerate keeps done items
  - Markdown export: login required, 404s, download headers and content, plus unit tests for the formatter
  - dashboard maths and time zones
  - simulator
- **UI (19 tests)**: form validation, the API client (errors, network failure, 401 logout, file download), the resolve dialog, and the triage card states.

The full flow (simulate → triage → acknowledge → resolve → post-mortem → dashboard) was also tested by hand in the browser, on desktop and phone widths, against MongoDB Atlas with real OpenRouter triage.

Bugs found and fixed during testing (details in the commit history):

- Jest could not connect to the in-memory MongoDB (a driver handshake error that happened only under Jest), so the API tests moved to Node's built-in runner.
- Triage could run in the middle of an alert storm. Repeat alerts now also push the debounced triage back.
- The rule-based summary showed a notification count that went stale while alerts kept arriving.
- The first steps did not list the most likely cause first.
- The template post-mortem pointed its runbook item at the noisiest alert instead of the likely cause.
- The timeline and header showed different times (`1m` vs `<1m`).
- The template post-mortem called every alert "critical" and listed services as "a, b" instead of "a and b".
- On phones the top bar and some cards ran off the right edge of the screen.
- The top bar named one AI model even when a fallback model had answered; it now says "AI on · OpenRouter", and each triage card shows the model that answered.

## Known limitations

- **Polling, not push.** The UI polls every 5 s (dashboard every 15 s). WebSockets or SSE would be better at scale.
- **Single team, no roles.** Every signed-in user sees and can change every incident; there is no on-call schedule or paging.
- **One API instance.** The triage scheduler and event bus run in-process. Pending triage is recovered on restart, but running several instances would need a job queue.
- **Grouping is rule-based.** It uses the `group` label or service. Cross-service correlation (e.g. "the DB caused the checkout errors") is left to the AI text, not to the grouping.
- **Free AI models** are rate-limited and sometimes slow or unavailable. During development the first-choice models were often busy, and the free daily quota ran out once. The app then uses the next model in the list, or the rules, so triage quality varies.
- **Security trade-offs for a demo:**
  - The webhook uses a shared secret, not signed payloads.
  - The JWT is stored in `localStorage`, with no refresh tokens.
- The Alertmanager/Grafana payload format is tested with sample payloads, not against a live Grafana instance.

## Screenshots

Taken from the running app (MongoDB Atlas, demo data from `npm run seed`, one live simulated outage).

**Incident queue:** 31 notifications from a bad deploy grouped into one open incident, next to the simulator.

![Incident queue](screenshots/1-incident-queue.jpg)

**Incident with AI triage:** the answer from a free OpenRouter model, labelled with the model and time it took.

![Incident with AI triage](screenshots/2-incident-ai-triage.jpg)

**Post-mortem:** facts computed from the incident, editable sections, and Download .md.

![Post-mortem](screenshots/3-postmortem.jpg)

**Dashboard:** MTTA, MTTR, noise reduction, incidents per day by severity (with a table view), noisiest alerts and open action items.

![Dashboard](screenshots/4-dashboard.jpg)

## Using Code0

Code0 (the `frigga.code0` VS Code extension) was connected to **OpenRouter** with the same free-tier key the app uses. Each activity below records what was asked, what Code0 did, and what was checked against the code afterwards: what it got right, what it got wrong, and what changed as a result.

### 1. Tracing the alert → incident flow (code understanding)

**Asked:** "Explain step by step how an alert sent to POST /api/webhooks/alerts becomes an incident. Which functions and files are involved?" (with `ingestion.service.js` open)

**What Code0 did:**
- It explored the repo by itself: listed folders, searched for the route, then read about 20 files (routes, middleware, controller, validator, services, models, utils).
- The first model (Gemma 4 26B) was busy, so Code0 switched to NVIDIA Nemotron 3.5 Super VL on its own and told me so.
- The answer walked through 6 steps and ended with a table of every file and function involved.

**Checked against the code:**
- **Correct:** the middleware chain and rate limit, the constant-time secret check, the validator's limits and severity aliases, the fingerprint, de-duplication, grouping, the reopen window, the duplicate-key retries, the atomic incident updates, and that a recovered alert never closes the incident by itself.
- **Wrong:** it said a new incident is triaged "immediately (no debounce)". Triage actually always waits `AI_TRIAGE_DELAY_MS` (8 s); `debounce: false` only meant "don't push back a timer that is already waiting".
- **Missed:** once triage has run, new alerts only mark it *stale*; they don't re-run it.

**Result:** the misreading came from a misleading option name. It was renamed to `schedule(id, { postponeIfWaiting })` and documented in `triage.service.js`. Useful for onboarding; the one wrong claim shows its explanations still need checking.

### 2. Building a feature: download a post-mortem as Markdown

**Asked:** one prompt describing the whole feature:
- a `GET /api/incidents/:number/postmortem/export` route following the existing route → controller → service pattern
- a pure Markdown formatter
- a "Download .md" button that sends the login token
- `node:test` tests for 401 / 404 / 200

**What Code0 did:**
- It planned the change and edited 6 files across the backend, frontend and tests.
- It also tried to run `git commit` on its own. It was stopped and told not to run any git commands; review and commits stay with the developer.
- Partway through, the OpenRouter **free-tier daily limit** ran out and the session stopped.

**Review of what it left (12 problems):**
- **Server would not start:**
  - the handler was named `export`, a reserved word
  - `Incident` was used without being imported
  - an unterminated string
  - a helper imported from a server file where it doesn't exist (it is a client helper)
  - a leftover stub that just throws
- **Wrong behaviour:**
  - the response sent the whole object as JSON instead of the Markdown text
  - the "What went well / wrong" sections were missing
- **Tests:**
  - written with Jest's `expect()` although the prompt said `node:test` (and the project has no Jest)
  - two tests called the wrong URL or forgot the token
- **Client:**
  - parsed the file as JSON and read fields that don't exist
  - showed the button only on drafts (backwards)
  - an extra `</div>` broke the build

**Kept from Code0's version:**
- the route / controller / service split
- the idea of a pure formatter function
- the fetch-plus-Blob download in the browser
- the 401 / 404 / 200 test cases it chose

**Fixed in review:**
- the formatter now uses the facts stored on the post-mortem and includes every section
- the export reuses the existing post-mortem lookup (`findForIncident`)
- a `download()` helper in the API client sends the token and reads the file name from `Content-Disposition`
- the tests were rewritten with `node:assert`
- added formatter unit tests and client tests

**Result:** the feature works end to end (checked in the browser against Atlas). It added 5 server tests and 2 client tests. Code0 laid out a multi-file feature quickly. With free models, though, the code needed a full review: it ignored a stated constraint (`node:test`) and left the server unable to start.

### 3. Security review, then fixing what was valid

**Asked:** a security review of `auth.js`, `webhookAuth.js`, `auth.service.js` and `app.js`:
- auth bypass, JWT handling, secrets in code, timing attacks, error leaks and missing rate limits
- each finding ranked by severity with a suggested fix
- no file edits and no git commands

**What Code0 found:** 6 findings. Each was checked against the code; claims about library behaviour were tested with a short script.

| # | Code0's finding | Its severity | Verdict |
|---|---|---|---|
| 1 | Tokens are signed without an expiry | High | **Wrong.** `expiresIn` is already set. The suggested fix (`iat: Date.now()` in the sign options) throws `"iat" is not allowed in "options"`. |
| 2 | Bcrypt cost is hard-coded | Medium | **Fair.** A configuration improvement rather than a vulnerability. |
| 3 | `jwt.verify` doesn't check `exp`/`nbf` | Medium | **Wrong.** `jsonwebtoken` checks both by default; an expired token is rejected with `TokenExpiredError`. The suggested options don't exist. |
| 4 | Error messages reveal internal state | Low | **Partly right.** "Account no longer exists" can be neutral. "Invalid email or password" is the same for both cases on purpose, and it lives in `auth.service.js`, not the middleware. |
| 5 | No rate limit on `/api` | Medium | **Partly right.** Login, register and the webhook already had limits; the other routes didn't. |
| 6 | An upper-case `X-WEBHOOK-SECRET` header fails | Low | **Wrong.** Express reads headers case-insensitively; a test request confirmed it. |

It correctly did not flag the constant-time webhook secret check or the pinned JWT algorithm.

**Then asked:** fix only findings 2, 4 and 5 (with the reasons the others were already handled), run the tests, and run no git commands.

**What Code0 did:**
- added `BCRYPT_ROUNDS` to the env schema (10–14, default 12) and to `.env.example`
- added a general rate limiter (1000 requests per 15 minutes) in the same style as the auth limiter
- made the deleted-account message neutral
- ran the tests (84 passing) and ran no git commands
- partway through, the first model was busy and Code0 switched to another free model on its own

**Review of its changes (2 problems):**
- It dropped the "4 rounds in tests" rule it had been asked to keep, so the comment above that line no longer matched the code. Its reply mentioned this but kept the change. It also said it had modified frontend files, which it hadn't.
- It applied the limiter to every route instead of `/api`, and it counted webhook calls too. That capped monitoring tools at 1000 calls per 15 minutes, overriding the webhook's own limit of 600 per minute.

**Fixed in review:**
- Tests use 4 rounds again.
- The limiter is mounted on `/api` and skips `/api/webhooks/*`.
- Checked with a script: API routes return 429 after 1000 calls, webhooks keep their own limit, and routes outside `/api` are unaffected.

**Result:** half of the review was wrong, including the only "High" finding, whose suggested fix would have broken sign-in. The valid half led to real hardening. A security review from a free model works as a checklist, not a verdict: every claim had to be checked against the code and the library's actual behaviour.

### Overall experience

- **Setup:** Code0 was connected to OpenRouter with a free-tier key (credit limit $0, so it can't spend money). No other AI provider was used.
- **Free models and limits:** when the first model was busy, Code0 switched to another free model on its own and said so. Building the feature used up the account's free daily quota partway through. In the security session it again switched models mid-task when the first one was busy.
- **Strengths:** it explores an unfamiliar codebase well. It found the right files by itself and explained the whole alert pipeline in minutes. It also laid out a multi-file feature in the project's existing structure, and with a tightly scoped prompt ("fix only these") it stayed inside the scope and ran no git commands.
- **Weaknesses:** its claims and code needed careful review. It misread one behaviour from an option's name, ignored explicit instructions twice (`node:test` instead of Jest; keeping 4 bcrypt rounds in tests), and left code that would not start. In the security review, 3 of 6 findings were wrong, including the one it rated High. It also tried to run `git commit` without being asked, so the rule "no git commands, I review and commit" had to be given explicitly.
- **How it was used:** Code0 as a fast first pass; tests, the browser and code review decided what was kept.
