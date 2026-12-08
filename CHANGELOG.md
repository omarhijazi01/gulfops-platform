# Changelog

## v1.0.0 — First portfolio release

### Application
- Employee, support agent and administrator workspaces with role-based access and session authentication.
- End-to-end incident lifecycle, assignments, escalation, investigation, resolution, conversation and file attachments.
- Asset inventory, employee onboarding/offboarding, knowledge base, business-calendar SLA policies and alerts.
- Operational reporting, CSV exports, audit history, encrypted backups and isolated restoration.

### Reliability and performance
- Automated frontend builds, unit and isolated PostgreSQL integration tests.
- Five Chromium end-to-end scenarios, including role restrictions, incident workflows and narrow viewport navigation.
- Compact workspace response, cancelled obsolete incident searches and hidden-tab polling suppression.
- Synthetic benchmark: 1,000 incidents and 5,000 history events; 12 to 8 workspace query invocations (excluding shared alert refresh), 1,731,632 to 405 uncompressed JSON bytes. Not a production latency benchmark.

### Monitoring and security
- Administrator monitoring dashboard, bounded request metrics, p50/p95 durations, process and database pool statistics, job status and recent server error correlation IDs.
- Session and recovery hardening, safe parser errors, origin validation, rate limiting and no-store API responses.
- Targeted tracked-file secret scan, registry dependency audits and non-root multi-stage production Docker image.

### Deployment and limitations
- React, Express, PostgreSQL, Render and Neon; existing schema versions 1 and 2 are preserved.
- Release checks run against disposable test databases. Production deployment must be verified separately.
- Monitoring is process-local and resets on restart. External alerting, persistent telemetry, malware scanning and independent penetration testing are not included.
- This is a portfolio release, not a production security certification.
