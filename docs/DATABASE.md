# Database design

PostgreSQL migrations are in [db/001.sql](../db/001.sql) and [db/002.sql](../db/002.sql). The conceptual diagram below shows the principal relationships; SQL migrations remain the source of truth for columns, indexes and constraints.

```mermaid
erDiagram
  ACCOUNTS ||--o{ SESSIONS : authenticates
  ACCOUNTS ||--o{ INCIDENTS : requests
  ACCOUNTS o|--o{ INCIDENTS : owns
  INCIDENTS ||--o{ HISTORY : records
  INCIDENTS ||--o{ COMMENTS : contains
  INCIDENTS ||--o{ ATTACHMENTS : contains
  INCIDENTS ||--o{ NOTIFICATIONS : generates
  ACCOUNTS ||--o{ NOTIFICATIONS : receives
  ACCOUNTS o|--o{ ASSETS : holds
  ACCOUNTS ||--o{ REQUESTS : subject
  ACCOUNTS ||--o{ SOLUTIONS : authors
  ACCOUNTS ||--o{ RECOVERY_REQUESTS : requests
  RECOVERY_REQUESTS ||--o{ RECOVERY_TOKENS : authorizes
  ACCOUNTS o|--o{ AUDIT : actor
```

| Table | Purpose |
|---|---|
| accounts, sessions | Identity and revocable sessions |
| incidents, history, comments, attachments | Incident records, activity and files |
| assets, requests, solutions | Inventory, account lifecycle and knowledge base |
| calendars, sla_policies | Business hours and priority targets |
| notifications | Account-scoped deadline alerts |
| recovery_requests, recovery_tokens | Administrator-mediated password recovery |
| auth_limits | Persistent authentication rate counters |
| audit | Append-only audit events |
| schema_versions | Migration tracking |

Seventeen application and migration tables are expected after versions 1 and 2. The design uses foreign keys, unique constraints, parameterized queries and transactions. Never expose a database connection string or password hashes in portfolio screenshots. Use disposable data for demonstrations.
