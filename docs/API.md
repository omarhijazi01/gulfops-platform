# REST API reference

Base path: `/api`. Same-origin JSON requests use server-side cookie sessions. State-changing requests require JSON objects. The API returns an error message and request ID for handled errors. See [server/app.js](../server/app.js) and [server/security.js](../server/security.js) for exact validation rules.

| Method | Path | Access / purpose |
|---|---|---|
| GET | /health, /live | Public readiness / liveness |
| POST | /login | Public sign-in |
| POST | /recovery/request, /recovery/reset | Account recovery |
| POST | /logout, /password | Authenticated account controls |
| GET | /desk?view=compact | Authenticated workspace |
| GET | /tickets | Scoped paginated incidents; search and filters |
| POST | /tickets | Create incident |
| GET | /tickets/:id | Authorized incident detail |
| POST | /tickets/:id/work | Agent or admin; workflow rules apply |
| POST | /tickets/:id/comments | Scoped comments; internal notes staff-only |
| POST | /tickets/:id/attachments | Scoped attachment upload |
| GET | /attachments/:id | Authorized file download |
| POST | /notifications/:id/read | Own notification |
| POST | /solutions | Staff knowledge publication |
| GET | /reports, /reports/export | Staff metrics and CSV export |
| POST | /people, /people/:id/profile | Admin account management |
| POST | /recovery/:id/issue | Admin-mediated recovery issuance |
| POST | /assets, /assets/:id/custody | Admin inventory controls |
| POST | /requests, /requests/:id/finish | Admin lifecycle controls |
| POST | /sla | Admin service policy configuration |
| GET | /audit, /monitoring | Admin governance and operational metrics |
| POST | /backups | Admin encrypted export |

Common response statuses: 200 success, 201 created, 202 accepted, 400 invalid input, 401 authentication required, 403 forbidden, 404 unavailable, 409 conflict, 413 payload too large, 415 unsupported format, 429 throttled, 5xx service error.

Temporary-password accounts must change their password before using operational routes. Employee records are requester-scoped, and all permission checks are enforced by the server. No production credentials are provided in this reference.
