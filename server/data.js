import { db, tx } from './store.js';
import { buildWorkspace } from './workspace.js';
import { fail, identifier, choice } from './validation.js';
import { slaState, businessMinutesBetween } from './sla.js';
import { groupCounts } from './metrics.js';

export async function accessibleTicket(client, id, user, lock = false) {
  const { rows: [ticket] } = await client.query(
    'SELECT * FROM incidents WHERE id=$1' + (lock ? ' FOR UPDATE' : ''), [identifier(id)]);
  if (!ticket || (user.role === 'employee' && ticket.requester !== user.id)) fail(404, 'Incident unavailable.');
  return ticket;
}

export async function activeActor(client, req) {
  const { rows: [user] } = await client.query('SELECT * FROM accounts WHERE id=$1 AND active FOR SHARE', [req.actor.id]);
  if (!user || user.role !== req.actor.role || user.force_password_change) fail(401, 'Your account access changed. Sign in again.');
  const session = await client.query('SELECT 1 FROM sessions WHERE account=$1 AND digest=$2 AND expires>now()', [user.id, req.authDigest]);
  if (!session.rowCount) fail(401, 'Your session has ended. Sign in again.');
  return user;
}

export async function ticketList(query, user) {
  const values = [], clauses = [];
  const add = (expression, value) => { values.push(value); clauses.push(expression.replaceAll('?', '$' + values.length)); };
  if (user.role === 'employee') add('i.requester=?', user.id);
  if (query.search) add("(i.title ILIKE ? OR i.details ILIKE ? OR ('INC-'||i.id::text) ILIKE ?)", '%' + String(query.search).slice(0, 100) + '%');
  if (query.state) add('i.state=?', choice(query.state, ['New','Assigned','Investigating','Waiting','Escalated','Resolved','Closed']));
  if (query.priority) add('i.priority=?', choice(query.priority, ['P1','P2','P3','P4']));
  if (query.category) add('i.category=?', choice(query.category, ['Access','Network','Software','Hardware']));
  if (query.owner === 'none') clauses.push('i.owner IS NULL');
  else if (query.owner) add('i.owner=?', identifier(query.owner));
  if (query.office) add('a.office=?', String(query.office).slice(0, 120));
  if (query.sla === 'overdue') clauses.push('(i.resolved IS NULL AND i.due<now())');
  if (query.sla === 'response') clauses.push('(i.responded IS NULL AND i.response_due<now() AND i.resolved IS NULL)');
  const start = query.from ? validDate(query.from) : null;
  const end = query.to ? validDate(query.to) : null;
  if (start && end && end < start) fail(400, 'The end date must follow the start date.');
  if (start) add("i.opened>=(?::date::timestamp AT TIME ZONE 'UTC')", start);
  if (end) add("i.opened<((?::date+1)::timestamp AT TIME ZONE 'UTC')", end);
  const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
  const page = Math.max(1, Math.min(100000, Number(query.page) || 1));
  const size = Math.max(1, Math.min(100, Number(query.size) || 20));
  if (!Number.isInteger(page) || !Number.isInteger(size)) fail(400, 'Invalid pagination.');
  const from = ' FROM incidents i JOIN accounts a ON a.id=i.requester LEFT JOIN accounts b ON b.id=i.owner';
  const { rows: [count] } = await db.query('SELECT count(*) AS total' + from + where, values);
  const result = await db.query(
    'SELECT i.*,a.name AS requester_name,a.office,b.name AS owner_name' + from + where +
    ' ORDER BY i.id DESC LIMIT $' + (values.length + 1) + ' OFFSET $' + (values.length + 2),
    [...values, size, (page - 1) * size]);
  return { tickets: result.rows.map(ticket => ({ ...ticket, sla: slaState(ticket) })), total: Number(count.total), page, size };
}

export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) fail(400, 'Use a valid date.');
  return value;
}

export async function refreshAlerts() {
  await db.query(
    `INSERT INTO notifications(account,incident,kind,message)
     SELECT a.id,i.id,deadline.kind,
       'INC-'||i.id||' · '||deadline.label||' · '||i.title
     FROM incidents i
     CROSS JOIN LATERAL (
       SELECT CASE WHEN i.response_due<now() THEN 'response_breach' ELSE 'response_warning' END AS kind,
         CASE WHEN i.response_due<now() THEN 'Response overdue' ELSE 'Response due within an hour' END AS label
       WHERE i.responded IS NULL AND i.response_due<=now()+interval '1 hour'
       UNION ALL
       SELECT CASE WHEN i.due<now() THEN 'resolution_breach' ELSE 'resolution_warning' END,
         CASE WHEN i.due<now() THEN 'Resolution overdue' ELSE 'Resolution due within an hour' END
       WHERE i.due<=now()+interval '1 hour'
     ) deadline
     JOIN accounts a ON a.active AND (a.id=i.owner OR a.role='admin')
     WHERE i.resolved IS NULL
     ON CONFLICT(account,incident,kind) DO NOTHING`);
}

export async function report(query) {
  const start = query.from ? validDate(query.from) : '2000-01-01';
  const end = query.to ? validDate(query.to) : '2100-01-01';
  if (end < start) fail(400, 'The end date must follow the start date.');
  const { rows } = await db.query(
    "SELECT i.*,a.office,b.name AS owner_name FROM incidents i JOIN accounts a ON a.id=i.requester LEFT JOIN accounts b ON b.id=i.owner WHERE i.opened>=($1::date::timestamp AT TIME ZONE 'UTC') AND i.opened<(($2::date+1)::timestamp AT TIME ZONE 'UTC') ORDER BY i.opened", [start, end]);
  const responded = rows.filter(t => t.responded);
  const resolved = rows.filter(t => t.resolved);
  const average = (items, key) => items.length ? Math.round(items.reduce((sum, item) =>
    sum + businessMinutesBetween(item.opened, item[key], item.calendar_snapshot), 0) / items.length * 10) / 10 : null;
  const attained = (items, endKey, dueKey) => items.length ?
    Math.round(items.filter(t => t[endKey] <= t[dueKey]).length / items.length * 1000) / 10 : null;
  const group = (key, list = rows) => groupCounts(list, key);
  const open = rows.filter(t => !t.resolved);
  return {
    from: start, to: end, timezone: 'UTC', total: rows.length,
    open: open.length, overdue: open.filter(t => Date.parse(t.due) < Date.now()).length,
    responseOverdue: open.filter(t => !t.responded && Date.parse(t.response_due) < Date.now()).length,
    responseMinutes: average(responded, 'responded'), resolutionMinutes: average(resolved, 'resolved'),
    responseAttainment: attained(responded, 'responded', 'response_due'),
    resolutionAttainment: attained(resolved, 'resolved', 'due'),
    responded: responded.length, resolved: resolved.length,
    byPriority: group('priority'), byCategory: group('category'), byState: group('state'),
    workload: group('owner_name', open),
    trends: Object.entries(rows.reduce((result, t) => {
      const day = new Date(t.opened).toISOString().slice(0, 10);
      result[day] = (result[day] || 0) + 1; return result;
    }, {})).map(([day, created]) => ({ day, created })),
    recurring: group('cause', resolved.filter(t => t.cause)).filter(item => item.count > 1),
    rows,
  };
}

export async function workspace(req) {
  await refreshAlerts();
  const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
  return buildWorkspace(req.actor, rows, req.query.view === 'compact');
}
