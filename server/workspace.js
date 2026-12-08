import { slaState } from './sla.js';

// The compact view omits data already fetched by the paginated incident and reporting endpoints.
export async function buildWorkspace(u, rows, compact = false) {
  const scope = u.role === 'employee' ? u.id : null;
  const tickets = compact ? [] : await rows(
    `SELECT i.*,a.name AS requester_name,a.office,b.name AS owner_name FROM incidents i
     JOIN accounts a ON a.id=i.requester LEFT JOIN accounts b ON b.id=i.owner
     WHERE ($1::int IS NULL OR i.requester=$1) ORDER BY i.id DESC`, [scope]);
  const history = compact ? [] : await rows(
    `SELECT h.*,a.name FROM history h JOIN incidents i ON i.id=h.incident JOIN accounts a ON a.id=h.actor
     WHERE ($1::int IS NULL OR i.requester=$1) ORDER BY h.id DESC`, [scope]);
  const assets = await rows(
    'SELECT x.*,a.name FROM assets x LEFT JOIN accounts a ON a.id=x.holder WHERE ($1::int IS NULL OR x.holder=$1) ORDER BY x.tag', [scope]);
  const people = scope ? [] : await rows('SELECT id,name,email,role,active,office,force_password_change FROM accounts ORDER BY name');
  const requests = u.role === 'admin' ? await rows('SELECT r.*,a.name FROM requests r JOIN accounts a ON a.id=r.person ORDER BY r.id DESC') : [];
  const solutions = await rows('SELECT id,title,body FROM solutions ORDER BY id DESC');
  const stats = compact || scope ? null : (await rows(
    "SELECT count(*) FILTER(WHERE resolved IS NULL AND due<now()) AS overdue,round(avg(extract(epoch FROM responded-opened)/60)::numeric,1) AS minutes,count(responded) AS replies FROM incidents"))[0];
  const recurring = compact || scope ? [] : await rows(
    'SELECT lower(cause) AS cause,count(*) AS total FROM incidents WHERE cause IS NOT NULL GROUP BY 1 HAVING count(*)>1 ORDER BY 2 DESC');
  const calendar = (await rows('SELECT * FROM calendars'))[0];
  const policies = await rows('SELECT * FROM sla_policies ORDER BY priority');
  const notifications = await rows('SELECT n.* FROM notifications n JOIN incidents i ON i.id=n.incident WHERE n.account=$1 AND ($2::int IS NULL OR i.requester=$2) ORDER BY n.id DESC LIMIT 100', [u.id,scope]);
  const recovery = u.role === 'admin' ? await rows(
    'SELECT r.id,r.created,r.issued_by,a.name,a.email FROM recovery_requests r JOIN accounts a ON a.id=r.account WHERE r.completed IS NULL AND a.active ORDER BY r.id DESC') : [];
  return { user: u, tickets: tickets.map(t => ({ ...t, sla: slaState(t) })), history, assets, people,
    requests, solutions, stats, recurring, calendar, policies, notifications, recovery };
}
