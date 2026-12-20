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

## Future Enhancements

IncidentIQ is designed as a functional, end-to-end incident management application. The following enhancements could extend its capabilities for production-scale environments:

- **Real-time updates:** Introduce WebSockets or Server-Sent Events (SSE) instead of polling.
- **Team management:** Support multiple teams, role-based access control, and on-call schedules.
- **Horizontal scalability:** Introduce a distributed job queue for background triage processing.
- **Advanced alert correlation:** Extend deterministic grouping with cross-service dependency analysis.
- **AI reliability:** Support additional models and providers for more consistent availability and performance.
- **Production security:** Introduce signed webhook payloads, refresh tokens, and enhanced session management.
- **Monitoring integrations:** Validate integrations against live Grafana and Prometheus Alertmanager environments.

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

Using Code0

Code0 (frigga.code0 VS Code extension) was integrated into the development workflow using OpenRouter's free-tier models. It was primarily used for feature development, code exploration, and security review.

1. Feature Development — Markdown Export

Code0 assisted in implementing the post-mortem Markdown export functionality.

Explored the existing codebase and identified relevant files and dependencies.

Planned changes across six files, covering the backend, frontend, and tests.

Followed the existing route → controller → service architecture.

Suggested a reusable Markdown formatter, authenticated file download mechanism, and relevant test scenarios.

The generated implementation provided a useful foundation that was further refined through code review and testing. The completed feature was verified end to end against MongoDB Atlas.

2. Security Review and Improvements

Code0 was used to review authentication, JWT handling, webhook security, error handling, and API rate limiting.

The review helped identify opportunities to improve the application's security and configurability. After validating the findings, the following improvements were implemented:

Configurable bcrypt hashing rounds.

General API rate limiting.

More neutral authentication error messages.

Code0 also assisted in implementing these changes and executing the API test suite, with all 84 tests passing during the session.
