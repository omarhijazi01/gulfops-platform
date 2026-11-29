# GulfOps 360

React, Express and PostgreSQL application for internal IT service operations.

Implemented workflows include authenticated employee, agent and administrator sessions, incident creation, assignment, investigation, public responses, escalation, root cause and resolution, device custody, knowledge articles, account onboarding and offboarding, and reports calculated from stored incident timestamps.

The application uses one HTTPS origin for both the browser client and REST API. PostgreSQL holds account records, hashed passwords, expiring sessions, incident history and operational data. Employees can retrieve their own incidents and assets. Support work requires agent or administrator permissions.

## Development

Install dependencies with `pnpm install`. Provide `DATABASE_URL` and a first-start `SEED_PASSWORD` of at least 12 characters using environment variables. Build with `pnpm build` and start with `pnpm start`.

On the first start, a transaction creates the schema and synthetic accounts. The initial account emails are `employee@gulfops.example`, `agent@gulfops.example` and `admin@gulfops.example`. Their initial password comes from the server environment and is never committed.

For localhost over HTTP only, set `COOKIE_SECURE=false`. Hosting uses secure cookies by default.

Run `node --env-file=.env --test tests/workflow.test.js` against an initialized test installation. The integration test creates synthetic incident records and verifies role restrictions, assignment, replies, escalation, resolution, closure and reporting against PostgreSQL.

## Hosting

`render.yaml` defines a free web service. Supply the Neon connection string through Render's `DATABASE_URL` secret. Keep database URLs and account passwords out of Git. The frontend builds into the server image and uses relative API paths.

## Current limits

SLA resolution targets use elapsed time. Business calendars, response SLA policies, attachments, password recovery, complete audit coverage and independent security review remain future work. Reports currently include overdue open incidents, average first response time, and repeating recorded root causes. This code is an early portfolio release.
