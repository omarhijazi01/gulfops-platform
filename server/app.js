import express from 'express';
import { fileURLToPath } from 'node:url';
import { db, tx, passwordHash } from './store.js';
import { HttpError, fail, text, choice, identifier, permit, boolean } from './validation.js';
import { securityHeaders, addPublicAuth, authenticate, addAccountAuth, issueRecovery, recordAudit } from './security.js';
import { workspace, accessibleTicket, activeActor, ticketList, report, validDate } from './data.js';
import { addBusinessMinutes, validateCalendar, slaState } from './sla.js';
import { exportData, encryptBackup } from './backup.js';
import { monitor } from './monitoring.js';

const categories = ['Access', 'Network', 'Software', 'Hardware'];
const priorities = ['P1', 'P2', 'P3', 'P4'];

function context(req) { return { actor: req.actor, requestId: req.requestId }; }
async function history(c, req, ticket, action, note = '') {
  await c.query('INSERT INTO history(incident,actor,action,note) VALUES($1,$2,$3,$4)',
    [ticket, req.actor.id, action, note]);
}
function csv(value) {
  let output = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(output)) output = "'" + output;
  return '"' + output.replaceAll('"', '""') + '"';
}
function validAttachment(body) {
  const filename = text(body.filename, 1, 150);
  if (/[\/\\\x00-\x1f\x7f]/.test(filename)) fail(400, 'Use a plain filename.');
  const encoded = text(body.content, 4, 1398104);
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    fail(400, 'Invalid file encoding.');
  }
  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length || bytes.length > 1048576) fail(413, 'Maximum attachment size is 1 MB.');
  const ext = filename.split('.').pop().toLowerCase();
  const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', pdf: 'application/pdf', txt: 'text/plain' }[ext];
  if (!mime || body.mime !== mime) fail(400, 'Use a PNG, JPEG, PDF or plain text file.');
  if (ext === 'png' && !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) fail(400, 'Invalid PNG file.');
  if (['jpg', 'jpeg'].includes(ext) && !bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) fail(400, 'Invalid JPEG file.');
  if (ext === 'pdf' && bytes.subarray(0, 5).toString() !== '%PDF-') fail(400, 'Invalid PDF file.');
  if (ext === 'txt') {
    try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { fail(400, 'Text files must use UTF-8.'); }
    if (bytes.includes(0)) fail(400, 'Binary data cannot be uploaded as text.');
  }
  return { filename, mime, bytes };
}

export function createApplication() {
  const app = express(), api = express.Router();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use('/api', monitor.middleware, api);
  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.use(express.json({ limit: '1500kb' }));
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) {
      if (req.headers['sec-fetch-site'] === 'cross-site') fail(403, 'Cross-site requests are blocked.');
      if (req.headers.origin) {
        let origin;
        try { origin = new URL(req.headers.origin); } catch { fail(403, 'Invalid origin.'); }
        if (origin.origin !== req.protocol + '://' + req.get('host')) fail(403, 'Origin mismatch.');
      }
      if (!req.is('application/json')) fail(415, 'Send JSON.');
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) fail(400, 'Send a JSON object.');
    }
    next();
  });
  api.get('/health', async (_, res) => {
    await db.query('SELECT 1'); res.json({ ok: true });
  });
  api.get('/live', (_, res) => res.json({ ok: true }));
  addPublicAuth(api);
  api.use(authenticate);
  addAccountAuth(api);

  api.get('/desk', async (req, res) => {
    if (req.actor.force_password_change) return res.json({ user: req.actor });
    res.json(await workspace(req));
  });
  api.use((req, res, next) => {
    if (req.actor.force_password_change) fail(403, 'Change your temporary password first.');
    next();
  });
  api.get('/tickets', async (req, res) => res.json(await ticketList(req.query, req.actor)));
  api.get('/tickets/:id', async (req, res) => {
    const ticket = await accessibleTicket(db, req.params.id, req.actor);
    const { rows: [names] } = await db.query(
      'SELECT a.name AS requester_name,a.office,b.name AS owner_name FROM accounts a LEFT JOIN accounts b ON b.id=$2 WHERE a.id=$1',
      [ticket.requester,ticket.owner]);
    const { rows: comments } = await db.query(
      `SELECT c.id,c.body,c.private,c.created,a.name FROM comments c JOIN accounts a ON a.id=c.author
       WHERE incident=$1 AND ($2 OR NOT private) ORDER BY c.id`, [ticket.id, req.actor.role !== 'employee']);
    const { rows: attachments } = await db.query(
      `SELECT f.id,f.filename,f.mime,octet_length(f.content) AS size,f.created,a.name
       FROM attachments f JOIN accounts a ON a.id=f.author WHERE incident=$1 ORDER BY f.id`, [ticket.id]);
    const { rows: events } = await db.query(
      'SELECT h.*,a.name FROM history h JOIN accounts a ON a.id=h.actor WHERE incident=$1 ORDER BY h.id DESC', [ticket.id]);
    res.json({ ticket: { ...ticket, ...names, sla: slaState(ticket) }, comments, attachments, events });
  });

  api.post('/tickets', async (req, res) => {
    const b = req.body;
    const title = text(b.title, 5, 160), details = text(b.details, 10, 3000);
    const priority = choice(b.priority, priorities), category = choice(b.category, categories);
    const id = await tx(async c => {
      const user = await activeActor(c, req);
      const { rows: [calendar] } = await c.query('SELECT * FROM calendars FOR SHARE');
      const { rows: [policy] } = await c.query('SELECT * FROM sla_policies WHERE priority=$1 FOR SHARE', [priority]);
      const now = new Date();
      const responseDue = addBusinessMinutes(now, policy.response_minutes, calendar);
      const due = addBusinessMinutes(now, policy.resolution_minutes, calendar);
      const { rows: [ticket] } = await c.query(
        `INSERT INTO incidents(title,details,category,priority,requester,opened,response_due,due,calendar_snapshot)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [title, details, category, priority, user.id, now, responseDue, due, calendar]);
      await history(c, req, ticket.id, 'Created', 'Ticket submitted');
      return ticket.id;
    }, context(req));
    res.status(201).json({ id });
  });

  api.post('/tickets/:id/work', async (req, res) => {
    permit(req.actor, 'admin', 'agent');
    const b = req.body;
    const action = choice(b.action, ['Assign', 'Investigate', 'Reply', 'Escalate', 'Resolve', 'Close', 'Wait', 'Reopen']);
    await tx(async c => {
      await activeActor(c, req);
      const ticket = await accessibleTicket(c, req.params.id, req.actor, true);
      if (b.version !== undefined && b.version !== ticket.version) fail(409, 'The ticket changed. Refresh before editing.');
      let state = ticket.state, owner = ticket.owner, cause = ticket.cause, note = '';
      if (action === 'Assign' || action === 'Escalate') {
        if (['Closed', 'Resolved'].includes(state)) fail(409, 'Reopen the incident before routing it.');
        const { rows: [agent] } = await c.query(
          "SELECT id,name FROM accounts WHERE id=$1 AND active AND role IN ('agent','admin') FOR SHARE", [identifier(b.owner)]);
        if (!agent) fail(400, 'Select an active support owner.');
        if (action === 'Escalate' && agent.id === owner) fail(409, 'Choose another escalation owner.');
        owner = agent.id;
        note = agent.name;
        if (action === 'Escalate') { state = 'Escalated'; note += ' · ' + text(b.note, 5, 1500); }
        else if (state === 'New') state = 'Assigned';
      } else {
        if (!owner || (req.actor.role !== 'admin' && owner !== req.actor.id)) fail(403, 'Only the assigned handler or administrator can work this incident.');
        const rules = {
          Investigate: ['Assigned', 'Escalated', 'Waiting'],
          Reply: ['Assigned', 'Investigating', 'Escalated', 'Waiting'],
          Resolve: ['Investigating', 'Escalated', 'Waiting'],
          Close: ['Resolved'], Wait: ['Investigating', 'Escalated'], Reopen: ['Resolved'],
        };
        if (!rules[action].includes(state)) fail(409, 'Action unavailable for this status.');
        if (action === 'Reply') {
          note = text(b.note, 2, 1500);
          await c.query('INSERT INTO comments(incident,author,body) VALUES($1,$2,$3)', [ticket.id, req.actor.id, note]);
        }
        if (action === 'Investigate' || action === 'Reopen') state = 'Investigating';
        if (action === 'Reopen') { note = text(b.note, 5, 1500); cause = null; }
        if (action === 'Wait') { state = 'Waiting'; note = text(b.note, 5, 1500); }
        if (action === 'Resolve') {
          cause = text(b.cause, 3); note = text(b.note, 5, 1500); state = 'Resolved';
        }
        if (action === 'Close') state = 'Closed';
      }
      await c.query(
        `UPDATE incidents SET state=$2,owner=$3,cause=$4,version=version+1,
         responded=CASE WHEN $5='Reply' THEN coalesce(responded,now()) ELSE responded END,
         resolved=CASE WHEN $5='Resolve' THEN now() WHEN $5='Reopen' THEN NULL ELSE resolved END
         WHERE id=$1`, [ticket.id, state, owner, cause, action]);
      await history(c, req, ticket.id, action, note);
    }, context(req));
    res.json({ ok: true });
  });

  api.post('/tickets/:id/comments', async (req, res) => {
    const body = text(req.body.body, 2, 4000);
    const internal = boolean(req.body.private);
    if (internal) permit(req.actor, 'admin', 'agent');
    await tx(async c => {
      await activeActor(c, req);
      const ticket = await accessibleTicket(c, req.params.id, req.actor, true);
      if (ticket.state === 'Closed') fail(409, 'Closed incidents do not accept comments.');
      await c.query('INSERT INTO comments(incident,author,body,private) VALUES($1,$2,$3,$4)',
        [ticket.id, req.actor.id, body, internal]);
      if (!internal && req.actor.role !== 'employee') {
        await c.query('UPDATE incidents SET responded=coalesce(responded,now()),version=version+1 WHERE id=$1', [ticket.id]);
      }
      await history(c, req, ticket.id, internal ? 'Internal note' : 'Comment', internal ? 'Support note added' : body);
    }, context(req));
    res.status(201).json({ ok: true });
  });

  api.post('/tickets/:id/attachments', async (req, res) => {
    const file = validAttachment(req.body);
    await tx(async c => {
      await activeActor(c, req);
      const ticket = await accessibleTicket(c, req.params.id, req.actor, true);
      if (ticket.state === 'Closed') fail(409, 'Closed incidents do not accept files.');
      await c.query('SELECT pg_advisory_xact_lock(360117)');
      const { rows: [usage] } = await c.query(
        'SELECT count(*) FILTER(WHERE incident=$1) AS count,coalesce(sum(octet_length(content)),0) AS total FROM attachments', [ticket.id]);
      if (Number(usage.count) >= 5) fail(409, 'Maximum five files per incident.');
      if (Number(usage.total) + file.bytes.length > 104857600) fail(409, 'Attachment storage limit reached.');
      await c.query('INSERT INTO attachments(incident,author,filename,mime,content) VALUES($1,$2,$3,$4,$5)',
        [ticket.id, req.actor.id, file.filename, file.mime, file.bytes]);
      await history(c, req, ticket.id, 'Attachment', file.filename);
    }, context(req));
    res.status(201).json({ ok: true });
  });
  api.get('/attachments/:id', async (req, res) => {
    const { rows: [file] } = await db.query('SELECT * FROM attachments WHERE id=$1', [identifier(req.params.id)]);
    if (!file) fail(404, 'Attachment unavailable.');
    await accessibleTicket(db, file.incident, req.actor);
    res.set('Content-Type', file.mime);
    res.set('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(file.filename).replaceAll("'",'%27'));
    res.send(file.content);
  });
  api.post('/notifications/:id/read', async (req, res) => {
    await db.query('UPDATE notifications SET read_at=now() WHERE id=$1 AND account=$2', [identifier(req.params.id), req.actor.id]);
    res.json({ ok: true });
  });
  api.post('/solutions', async (req, res) => {
    permit(req.actor, 'admin', 'agent');
    await tx(async c => {
      await activeActor(c, req);
      await c.query('INSERT INTO solutions(title,body,author) VALUES($1,$2,$3)',
        [text(req.body.title, 3), text(req.body.body, 10, 4000), req.actor.id]);
    }, context(req));
    res.status(201).json({ ok: true });
  });

  api.get('/reports', async (req, res) => {
    permit(req.actor, 'agent', 'admin');
    const result = await report(req.query);
    delete result.rows;
    res.json(result);
  });
  api.get('/reports/export', async (req, res) => {
    permit(req.actor, 'agent', 'admin');
    const result = await report(req.query);
    const rows = [['Reference','Subject','Branch','Priority','Status','Opened UTC','First response UTC','Resolved UTC','Root cause'],
      ...result.rows.map(t => ['INC-' + t.id,t.title,t.office,t.priority,t.state,t.opened?.toISOString(),t.responded?.toISOString(),t.resolved?.toISOString(),t.cause])];
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="gulfops-incidents.csv"');
    res.send('\uFEFF' + rows.map(row => row.map(csv).join(',')).join('\r\n'));
  });

  api.use((req, res, next) => { permit(req.actor, 'admin'); next(); });
  api.post('/people', async (req, res) => {
    const b = req.body, email = text(b.email).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email.');
    const encoded = await passwordHash(text(b.password, 12, 128));
    await tx(async c => {
      await activeActor(c, req);
      await c.query(
        'INSERT INTO accounts(name,email,office,role,password_digest,active,force_password_change) VALUES($1,$2,$3,$4,$5,false,$6)',
        [text(b.name), email, text(b.office), choice(b.role, ['employee','agent','admin']), encoded, boolean(b.force_password_change)]);
    }, context(req));
    res.status(201).json({ ok: true });
  });
  api.post('/people/:id/profile', async (req, res) => {
    const id = identifier(req.params.id), b = req.body;
    await tx(async c => {
      await activeActor(c, req);
      await c.query('SELECT pg_advisory_xact_lock(360118)');
      const { rows: [person] } = await c.query('SELECT * FROM accounts WHERE id=$1 FOR UPDATE', [id]);
      if (!person) fail(404, 'Account unavailable.');
      const role = choice(b.role, ['employee','agent','admin']);
      if (person.id === req.actor.id && role !== person.role) fail(409, 'Use another administrator to change your role.');
      if (person.role !== role) {
        if ((await c.query('SELECT 1 FROM incidents WHERE owner=$1 AND resolved IS NULL', [id])).rowCount) {
          fail(409, 'Reassign active incidents before changing this role.');
        }
        await c.query('DELETE FROM sessions WHERE account=$1', [id]);
      }
      await c.query('UPDATE accounts SET name=$2,office=$3,role=$4 WHERE id=$1', [id, text(b.name), text(b.office), role]);
    }, context(req));
    res.json({ ok: true });
  });
  api.post('/recovery/:id/issue', issueRecovery);

  api.post('/assets', async (req, res) => {
    const b = req.body;
    await tx(async c => {
      await activeActor(c, req);
      await c.query('INSERT INTO assets(tag,model,kind,serial,warranty,notes) VALUES($1,$2,$3,$4,$5,$6)',
        [text(b.tag),text(b.model),text(b.kind || 'Laptop'),b.serial ? text(b.serial) : null,
          b.warranty ? validDate(b.warranty) : null, b.notes ? text(b.notes, 0, 1000) : '']);
    }, context(req));
    res.status(201).json({ ok: true });
  });
  api.post('/assets/:id/custody', async (req, res) => {
    await tx(async c => {
      await activeActor(c, req);
      const holder = req.body.person ? identifier(req.body.person) : null;
      if (holder && !(await c.query('SELECT 1 FROM accounts WHERE id=$1 AND active FOR SHARE', [holder])).rowCount) {
        fail(400, 'Select an active employee.');
      }
      const result = await c.query('UPDATE assets SET holder=$2 WHERE id=$1', [identifier(req.params.id), holder]);
      if (!result.rowCount) fail(400, 'Select an existing asset.');
    }, context(req));
    res.json({ ok: true });
  });
  api.post('/requests', async (req, res) => {
    const kind = choice(req.body.kind, ['Onboard','Offboard']), person = identifier(req.body.person);
    if (person === req.actor.id) fail(409, 'Select another account.');
    await tx(async c => {
      await activeActor(c, req);
      const { rows: [account] } = await c.query('SELECT * FROM accounts WHERE id=$1 FOR SHARE', [person]);
      if (!account || account.active !== (kind === 'Offboard')) fail(409, 'Request does not match account status.');
      await c.query('INSERT INTO requests(person,kind,requested_by) VALUES($1,$2,$3)', [person,kind,req.actor.id]);
    }, context(req));
    res.status(201).json({ ok: true });
  });
  api.post('/requests/:id/finish', async (req, res) => {
    await tx(async c => {
      await activeActor(c, req);
      const { rows: [request] } = await c.query('SELECT * FROM requests WHERE id=$1 AND finished IS NULL FOR UPDATE', [identifier(req.params.id)]);
      if (!request || request.person === req.actor.id) fail(409, 'Request unavailable.');
      await c.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [request.person]);
      if (request.kind === 'Offboard') {
        if ((await c.query('SELECT 1 FROM incidents WHERE owner=$1 AND resolved IS NULL', [request.person])).rowCount) {
          fail(409, 'Reassign active incidents first.');
        }
        await c.query('DELETE FROM sessions WHERE account=$1', [request.person]);
        await c.query('UPDATE assets SET holder=NULL WHERE holder=$1', [request.person]);
        await c.query('UPDATE recovery_requests SET completed=now() WHERE account=$1 AND completed IS NULL', [request.person]);
      }
      await c.query('UPDATE accounts SET active=$2 WHERE id=$1', [request.person, request.kind === 'Onboard']);
      await c.query('UPDATE requests SET finished=now(),finished_by=$2 WHERE id=$1', [request.id,req.actor.id]);
    }, context(req));
    res.json({ ok: true });
  });
  api.post('/sla', async (req, res) => {
    let calendar;
    try { calendar = validateCalendar(req.body.calendar); }
    catch (error) { fail(400, error.message); }
    const name = text(calendar.name);
    const policies = req.body.policies;
    if (!Array.isArray(policies) || policies.length !== 4 || policies.some(p => !p || typeof p !== 'object' || Array.isArray(p)) || new Set(policies.map(p => p.priority)).size !== 4) fail(400, 'Provide all four priority policies.');
    for (const p of policies) {
      choice(p.priority, priorities);
      if (!Number.isInteger(p.response_minutes) || !Number.isInteger(p.resolution_minutes) ||
          p.response_minutes < 1 || p.resolution_minutes < p.response_minutes || p.resolution_minutes > 43200) {
        fail(400, 'Use positive SLA minutes with resolution at or after response, up to 43200.');
      }
    }
    // Reject configurations that cannot schedule even the longest configured target.
    try { addBusinessMinutes(new Date(), Math.max(...policies.map(p => p.resolution_minutes)), calendar); }
    catch { fail(400, 'The working calendar cannot schedule the configured targets.'); }
    await tx(async c => {
      await activeActor(c, req);
      await c.query('UPDATE calendars SET name=$1,timezone=$2,weekdays=$3,start_minute=$4,end_minute=$5,holidays=$6 WHERE id=1',
        [name,calendar.timezone,calendar.weekdays,calendar.start_minute,calendar.end_minute,calendar.holidays]);
      for (const p of policies) await c.query('UPDATE sla_policies SET response_minutes=$2,resolution_minutes=$3 WHERE priority=$1', [p.priority,p.response_minutes,p.resolution_minutes]);
    }, context(req));
    res.json({ ok: true });
  });
  api.get('/monitoring', (req, res) => {
    permit(req.actor, 'admin');
    const memory = process.memoryUsage();
    res.json({ ...monitor.snapshot(),
      memory: { rssBytes: memory.rss, heapUsedBytes: memory.heapUsed },
      databasePool: { total: db.totalCount, idle: db.idleCount, waiting: db.waitingCount },
    });
  });
  api.get('/audit', async (req, res) => {
    const page = Math.max(1, Math.min(100000, Math.floor(Number(req.query.page) || 1)));
    const entity = req.query.entity ? text(req.query.entity) : null;
    const search = req.query.search ? '%' + text(req.query.search, 1, 100) + '%' : null;
    const params = [entity,search];
    const where = ' WHERE ($1::text IS NULL OR u.entity=$1) AND ($2::text IS NULL OR u.action ILIKE $2 OR a.name ILIKE $2 OR u.record_id ILIKE $2)';
    const from = ' FROM audit u LEFT JOIN accounts a ON a.id=u.actor';
    const { rows: [count] } = await db.query('SELECT count(*) AS total' + from + where, params);
    const { rows } = await db.query('SELECT u.*,a.name AS actor_name' + from + where +
      ' ORDER BY u.id DESC LIMIT 30 OFFSET $3', [...params,(page-1)*30]);
    res.json({ events: rows, total: Number(count.total), page });
  });
  api.post('/backups', async (req, res) => {
    const passphrase = text(req.body.passphrase, 16, 128);
    const bytes = await tx(async c => {
      await activeActor(c, req);
      await recordAudit(c, req.actor.id, req.requestId, 'Encrypted backup exported');
      return encryptBackup(await exportData(c), passphrase);
    }, { ...context(req), snapshot: true });
    res.set('Content-Type', 'application/octet-stream');
    res.set('Content-Disposition', 'attachment; filename="gulfops-' + new Date().toISOString().slice(0,10) + '.gops"');
    res.send(bytes);
  });

  api.use((req, res) => res.status(404).json({ error: 'Unknown API endpoint.' }));
  app.use(express.static(fileURLToPath(new URL('../dist/', import.meta.url))));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const code = error.status || ({ '57014':503, '23505':409,'23503':400,'22P02':400,'22007':400,'22008':400,'40P01':409,'40001':409 }[error.code]) || 500;
    if (code >= 500) console.error('Request failed', req.requestId, error.code || error.name);
    res.status(code).json({
      error: error instanceof HttpError && code < 500 ? error.message : code === 413 ? 'Request is too large.' : code === 415 ? 'Unsupported request format.' : code === 409 ? 'A conflicting change exists. Refresh and try again.' :
        code >= 500 ? 'Service error. Use the request ID when contacting support.' : 'Invalid record or value.',
      requestId: req.requestId,
    });
  });
  return app;
}
