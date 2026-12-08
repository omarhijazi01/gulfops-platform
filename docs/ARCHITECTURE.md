# GulfOps 360 — Architecture

GulfOps 360 is a portfolio IT service management system for a multi-office organization. It models an employee service desk, support-agent queue and administrative controls rather than claiming to be a certified enterprise ITSM product.

## System context

```mermaid
flowchart LR
  E[Employee] --> B[React workspace]
  S[Support agent] --> B
  A[Administrator] --> B
  B -->|Same-origin HTTPS JSON| X[Express API]
  X -->|Parameterized SQL and transactions| P[(Neon PostgreSQL)]
  X --> M[Process-local monitoring]
  X --> J[SLA alerts and session cleanup]
  J --> P
  G[GitHub Actions] --> T[Disposable PostgreSQL and Chromium]
  R[Render Docker service] --> X
```

## Design choices

| Layer | Implementation | Reason |
|---|---|---|
| Web | React, Vite, JavaScript | Responsive browser interface and component reuse |
| API | Express | Explicit REST routes and middleware |
| Data | PostgreSQL, pg | Constraints, transactional workflows and auditability |
| Identity | Hashed session tokens, HttpOnly cookies, scrypt | Server-side revocation and no browser token storage |
| Deployment | Multi-stage non-root Docker, Render, Neon | Reproducible build and managed data service |
| Verification | Node test runner, Playwright, GitHub Actions | Isolated unit, integration and browser checks |

## Request lifecycle

```mermaid
sequenceDiagram
  participant U as Browser
  participant A as Express
  participant D as PostgreSQL
  U->>A: Create incident
  A->>D: Validate session and begin transaction
  A->>D: Read SLA calendar and policy
  A->>D: Insert incident and history
  D-->>A: Commit
  A-->>U: 201 and incident ID
  U->>A: Read incident detail
  A->>D: Enforce role and requester scope
  D-->>A: Authorized records
  A-->>U: JSON response
```

## Data flow and consistency

The browser uses the compact workspace response and separate paginated ticket queries. Ticket writes use database transactions and row locks; state changes can check an incident version. Service calendars are captured when incidents are created. Database triggers maintain append-only audit history. Attachments are stored in PostgreSQL with size and type constraints. Backups are encrypted exports, with restoration to a separate schema.

## Operational boundaries

Monitoring is process-local and resets after restart. Public health checks disclose only a small status response. This design does not provide distributed tracing, high availability, independent penetration testing, malware scanning or a contractual SLA. Production deployment identity must be verified separately from a GitHub release.
