# GulfOps 360

Release history: [CHANGELOG.md](CHANGELOG.md).

Enterprise IT service management portfolio application with React, Express and PostgreSQL.

Live application — https://gulfops-platform.onrender.com

## Features

- Employee, IT agent and administrator access enforced by REST endpoints.
- Incident assignment, investigation, waiting, escalation, resolution, closure and reopening, with optimistic version checks.
- Public employee conversations, private support notes and authenticated attachment downloads.
- Server-side search, branch/category/priority/status/owner/date filters and pagination.
- Configurable business calendar, timezone, holidays and priority response/resolution targets.
- Persisted in-app SLA warnings, missed-target alerts and read status.
- Asset inventory, warranty and serial details, custody, onboarding and offboarding.
- Account profile and role administration, temporary-password enforcement, password changes and administrator-mediated recovery.
- Knowledge publishing and search, append-only operational audit, dated performance reports and CSV export.
- AES-256-GCM encrypted logical backups and verified restoration into a separate empty PostgreSQL schema.

## Run

Use Node.js 24 and pnpm 11.25.0. Install dependencies with `pnpm install --frozen-lockfile`. Copy `.env.example` to `.env`, set a PostgreSQL connection string and a first-start seed password, then run:

```text
pnpm build
node --env-file=.env server/main.js
```

Open http://127.0.0.1:8080. For Docker Compose, set `DB_PASSWORD` and `SEED_PASSWORD` in the environment and run `docker compose up --build`.

On first startup, versioned SQL migrations initialize synthetic accounts at `employee@gulfops.example`, `agent@gulfops.example` and `admin@gulfops.example`. Their password comes from `SEED_PASSWORD`. Keep it out of Git.

Migrations preserve existing rows. New service targets use the current calendar snapshot. Earlier incidents retain their established deadlines and legacy elapsed-time behavior where no snapshot exists.

## Support clock

Default working hours are Sunday through Thursday, 09:00–17:00 in Asia/Amman. Administrators can configure days, timezone, opening/closing times and holiday dates.

Priority targets use business minutes. Waiting keeps the service clock running. Reopening preserves the original deadline and first response time. Reports show their sample sizes and period. Legacy incidents contribute elapsed minutes when no business calendar was recorded.

Alerts are persisted within an hour of a target and after a breach. They run every minute while the web service is awake and on workspace load. The free host can sleep. Alerts appear inside the application.

## Account recovery

A user requests recovery from the sign-in screen. An administrator verifies identity through the organization's process and issues a one-time link valid for 15 minutes. The administrator delivers that link directly to the employee. The app does not send email. Reissuing a link invalidates earlier links. Password change/recovery revokes existing sessions.

An account marked for a first-use password change can access only password change and sign-out until it sets a new password.

## Files and audit

Files use authenticated access and are stored in PostgreSQL. PNG, JPEG, PDF and UTF-8 text are accepted, with signature/encoding validation, 1 MB per file, five files per incident and 100 MB total attachment storage. Downloads use attachment disposition. Files are not malware-scanned.

Employee requests and their attachments are scoped to the requester. Private support note bodies are visible only to support roles. Audit data excludes password hashes and attachment bytes, records verified actors and request IDs, and rejects ordinary SQL UPDATE/DELETE operations. Database owners still require administrative access controls.

## Verification

`node --test tests/sla.test.js` runs deterministic calendar and encrypted-backup tests.

With a running test application and its seed password, run the integration tests sequentially:

```text
node --env-file=.env.validation --test --test-concurrency=1 tests/workflow.test.js tests/operations.test.js tests/upgrade.test.js tests/service-controls.test.js
```

Set `TEST_URL` to the test application's API URL. Integration tests create clearly marked synthetic accounts and tickets. `service-controls.test.js` also needs `DATABASE_URL` for that same isolated test database, because it simulates missed deadlines and verifies audit protection. Run this test against a dedicated validation branch.

Tests cover role restrictions, employee record isolation, lifecycle transactions, asset custody, business targets, private notes, file validation/authorization/limits, conflicting writes, session revocation, recovery-link reuse, audit privacy, reports, alerts and encrypted backup contents.

## Backup and restore

Administrators can download encrypted backups from Audit & backup. Use a unique passphrase with at least 16 characters and keep it separately. Backups include account password hashes and incident files. Sessions, authentication rate counters and recovery tokens are excluded.

For a command-line backup, set `BACKUP_PASSPHRASE` in your environment and run:

```text
node --env-file=.env scripts/backup.mjs backups/gulfops.gops
```

Restore using a separate database or a new isolated schema:

```text
node --env-file=.env.validation scripts/restore.mjs backups/gulfops.gops gulfops_restore_verification
```

The restore command creates the named schema and refuses existing schemas. It verifies every table's row count and content, including attachment bytes. The existing application schema remains intact. Restored sessions are empty. A recovery drill should verify sign-in and operational records before switching an application connection to a restored environment.

Backups are exported on demand. Scheduled independent storage can be added by a deployment operator using these scripts and private environment secrets.

## Hosting and security

Render serves the frontend and API from one HTTPS origin. Neon hosts PostgreSQL. Only `DATABASE_URL` and the initial `SEED_PASSWORD` belong in host environment secrets. Local HTTP development sets `COOKIE_SECURE=false`; hosted environments use secure cookies by default.

Security controls include scrypt password hashing, hashed expiring session tokens, JSON and same-origin write checks, durable authentication throttling, least-role API checks, parameterized SQL, file quotas, restrictive browser security headers and transactional audit records. The dependency audit is part of release verification. Formal penetration testing, malware scanning, high availability and a production operational certification are outside this portfolio release.

## Security verification

The security workflow checks tracked text files for common secret formats without printing matched values, audits application and browser-test dependencies against the package registry, and builds the non-root production container. High/critical dependency findings fail the check. This targeted source scan is not a full Git-history secret scan or penetration test. Review all reported severities before release, rotate any exposed credentials, and use independent production security review before handling real company data. Password changes invalidate pending recovery links; sensitive writes recheck the active session. Parser errors return safe messages instead of request contents.

## Browser end-to-end tests

The separate `e2e/` package uses pinned Playwright 1.57.0 and Chromium. It does not change production dependencies or the application lockfile. GitHub Actions provisions a disposable PostgreSQL service and uploads reports and failure diagnostics. Tests use synthetic accounts and incidents only.

To run locally, create a fresh disposable PostgreSQL database named `gulfops_e2e` on localhost, build the application, and set `E2E_DATABASE_URL` and `E2E_SEED_PASSWORD` (at least 12 characters) in your shell. Never point the suite at the production database. Then run:

```sh
npm install --prefix e2e --no-package-lock
cd e2e
npx --no-install playwright install chromium
npm test
```

The suite starts its own server on port 8091 and checks login, session restoration, sign-out, incident handling, private notes, access restrictions, reports and narrow viewport navigation. Use a fresh database for repeatable runs. The HTML report is in `e2e/playwright-report`.

## Workspace performance

The web client uses `GET /api/desk?view=compact`, omitting the full ticket/history lists and duplicate report aggregates. The existing `/api/desk` response is unchanged for compatibility. Ticket pages and reports continue to use their dedicated endpoints. Background workspace refresh is skipped while the tab is hidden; superseded incident-list requests are cancelled.

Run `node scripts/benchmark-workspace.mjs` for a deterministic synthetic comparison (1,000 incidents and 5,000 history events). It measures returned JSON bytes and query invocations, excluding the shared alert-refresh statement. This is not a production latency or throughput benchmark. The same script is executed by CI.

## Operational monitoring

The administrator-only Monitoring page and `GET /api/monitoring` expose process-lifetime request/error counts, a bounded recent sample (1,000 API responses) for p50/p95 duration, memory and database pool statistics, background task results and up to 20 recent 5xx errors with correlation IDs. Metrics reset on restart and are per instance; they are not durable or distributed telemetry. JSON logs can be viewed in the hosting platform logs. Only route templates, HTTP method/status, duration and generated request IDs are included, not request bodies, query strings, cookies or passwords. Public `/api/live` checks process responsiveness; existing `/api/health` checks database readiness. Neither exposes detailed metrics. External uptime alerts and retention are not configured by this change.

## Release procedure

The v1.0.0 publication workflow checks the package version, requires successful verification, Chromium and security workflows for the exact main commit, and publishes a GitHub release with the changelog. Deployment status is separate from the source release. Check the Render deployment commit and HTTPS health endpoint before reporting that the release is live.

## Technical documentation

- [Architecture and request flow](docs/ARCHITECTURE.md)
- [Database model](docs/DATABASE.md)
- [REST API reference](docs/API.md)
- [Operations and release runbook](docs/OPERATIONS.md)
- [Portfolio case study and CV entry](docs/PORTFOLIO.md)

Screenshots should be captured with synthetic test data; do not publish private credentials or production records.
