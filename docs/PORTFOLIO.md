# Portfolio case study — GulfOps 360

## Problem
Distributed support teams need a consistent way to receive incidents, route work, manage equipment and measure service performance.

## Solution
A role-based IT service operations platform combining a React workspace, Express API, transactional PostgreSQL storage, service-level policies, audit history, encrypted backups and operational monitoring.

## Engineering highlights
- Implemented incident workflow with assignment, investigation, escalation, waiting, resolution and closure.
- Integrated employee lifecycle and equipment custody, role-based access and account recovery.
- Automated builds, unit tests, database integration tests, Chromium E2E scenarios and dependency/security checks with GitHub Actions.
- Optimized workspace loading by separating paginated incident data from the initial workspace payload.
- Added correlation IDs, structured logging, bounded latency metrics, database pool statistics and admin monitoring.
- Built a reproducible non-root Docker deployment architecture.

## Measured result
A reproducible synthetic fixture with 1,000 incidents and 5,000 history entries measured workspace query invocations decreasing from 12 to 8 (excluding shared alert refresh), and uncompressed workspace JSON decreasing from 1,731,632 bytes to 405 bytes. This is a fixture-specific payload and query-count benchmark, not a live latency or throughput result.

Five Chromium scenarios passed on the verified Playwright branch. Consult the latest repository checks for the exact release commit.

## Demo walkthrough
1. Sign in using a synthetic employee account in a disposable environment; create a support incident.
2. Open a separate agent session; assign, investigate, comment and resolve.
3. Show the employee's scoped incident view and status.
4. Show administrator SLA settings, assets, reporting and monitoring.
5. Explain the test pipeline, benchmark and production limitations.

## CV-ready project entry
**GulfOps 360 | Full-stack IT Service Management Portfolio Project**  
React, JavaScript, Express, PostgreSQL, Docker, GitHub Actions, Playwright, Render, Neon
- Developed a role-based IT service management platform covering incident lifecycle, asset inventory, SLA tracking, audit history and operational reporting.
- Implemented automated unit, integration, browser and security checks and a non-root container build.
- Reduced workspace query invocations from 12 to 8 in a reproducible synthetic benchmark; implemented structured request monitoring and error correlation.

Repository: https://github.com/omarhijazi01/gulfops-platform

The deployment URL is https://gulfops-platform.onrender.com. Check the currently deployed commit before describing the latest release as live. Do not claim production customer adoption, independent certification or measured live performance.
