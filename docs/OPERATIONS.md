# Operations runbook

## Local startup

Use Node 24, pnpm 11.25.0 and a disposable PostgreSQL database. Copy the environment template and configure it privately. Never commit credentials.

```sh
pnpm install --frozen-lockfile
pnpm build
node --env-file=.env server/main.js
```

## Release verification

- Confirm all three workflows (Verify GulfOps, GulfOps browser tests, GulfOps security checks) succeeded for the exact main commit.
- Confirm the release tag resolves to that commit.
- In Render, confirm the deployed commit matches the release and the deployment status is live.
- Check HTTPS /api/health and /api/live for a successful status. The readiness check performs a database query.
- Verify Neon schema versions 1 and 2 using read-only metadata queries.
- Use a disposable environment for login and write-flow smoke tests. Do not test writes against production without a separate authorization and rollback plan.

## Troubleshooting

If the app fails readiness, inspect Render logs for the generated request ID and check database availability without printing secrets. If a deployment fails, retain the last known-good deployment while diagnosing the build. Never reset or recreate the production database as a routine fix.

For backup and restore, follow the repository README. Restore only into a fresh isolated schema and verify the contents before considering a recovery cutover.

## Current scope

The admin monitoring page refreshes while visible. Metrics are in memory; use hosting logs for historical diagnostics according to the hosting retention policy. External uptime alerts and durable telemetry are future enhancements.
