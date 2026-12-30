# PropertySphere (Project 13)
A compact, runnable core. It is **not** the full required stack or all 15 assessments.

## Run
Needs Node 22.13+ and Python 3. No packages to install.
`npm start`, open http://localhost:3000. `npm test` runs tests. `docker compose up --build` for Docker.
Demo users: `<role>@demo.test` / `demo123` (prospect, tenant, owner, owner2, broker, facility, admin).
Demo flow: prospect applies, owner approves and drafts, prospect signs, owner activates, prospect pays rent.
Delete `propertysphere.db` to reset.

## Design
Browser -> Node HTTP API (`src/server.js`) -> rules (`src/service.js`) -> SQLite (`src/db.js`); Python (`analytics/`) for metrics and distance.
- Overlapping active leases are blocked by database triggers; lease end dates are inclusive.
- A draft lease is not a tenancy: approval and signature are required before activation.
- Payments are idempotent by key; multi-step writes use transactions.
- API (`/api/v1`): login, logout, units, search, inquiries, applications(/:id/decision), leases(/:id/sign|activate), dues, payments, maintenance(/:id/status), analytics.

## Assessment status
| # | Assessment | Status |
|---|---|---|
|01|Frontend|Partial: single HTML dashboard, not Next.js; no CRM or listing detail page|
|02|Backend APIs|Partial: Node HTTP, not Express; no create/edit property or listing|
|03|Database|Partial: SQLite, not PostgreSQL; no listing history or occupants|
|04|Authorization|Partial: roles and ownership done; no document storage, no refresh tokens|
|05|Python analytics|Done for basic indicators; no benchmark|
|06|Geospatial|Partial: haversine in Python, not FastAPI; no area analytics|
|07|Lifecycle|Partial: no renewals; no inquiry-to-application link|
|08|Integrations|Mocked signature and payment only; maps, storage, notifications missing|
|09|Docker|Partial: one container; no Postgres, Redis, workers; not built or run here|
|10|Git collaboration|Not done: needs your repository|
|11|CI/CD|Partial: test and build workflow; never run; no lint, scans or deploy|
|12|Workflow tests|Partial: one end-to-end API test; no renewal or browser tests|
|13|API documentation|Summary only; no OpenAPI or Postman|
|14|Deployment|Not done|
|15|Incidents|Partial: overlap, duplicate, mismatch and access cases tested; no write-up|

Also missing: diagrams, coverage report, pagination, metrics, demo recording. Sessions are in memory and the password salt is fixed: demo only.
