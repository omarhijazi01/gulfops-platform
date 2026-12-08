import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { db, tx, matches, passwordHash } from './store.js';
import { text, fail, identifier } from './validation.js';

export const digest = value => createHash('sha256').update(value).digest('hex');
export const sessionDigest = request =>
  digest(/(?:^|;\s*)ops=([a-f0-9]{64})(?:;|$)/.exec(request.headers.cookie ?? '')?.[1] ?? '');
const cookieOptions = {
  httpOnly: true, sameSite: 'strict', secure: process.env.COOKIE_SECURE !== 'false',
  maxAge: 28800000, path: '/',
};

export function securityHeaders(req, res, next) {
  req.requestId = randomUUID();
  res.set({
    'X-Request-ID': req.requestId,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  });
  if (process.env.COOKIE_SECURE !== 'false') res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}

export async function throttle(key, max) {
  const { rows: [row] } = await db.query(
    `INSERT INTO auth_limits(key,attempts,expires) VALUES($1,1,now()+interval '15 minutes')
     ON CONFLICT(key) DO UPDATE SET
       attempts=CASE WHEN auth_limits.expires<now() THEN 1 ELSE auth_limits.attempts+1 END,
       expires=CASE WHEN auth_limits.expires<now() THEN now()+interval '15 minutes' ELSE auth_limits.expires END
     RETURNING attempts`, [digest(key)]);
  if (row.attempts > max) fail(429, 'Too many attempts. Try again in 15 minutes.');
}

export function addPublicAuth(api) {
  api.post('/login', async (req, res) => {
    const email = text(req.body.email).toLowerCase();
    const password = text(req.body.password, 1, 128);
    await throttle('ip:' + req.ip, 100);
    await throttle('login:' + email + ':' + req.ip, 20);
    const { rows: [user] } = await db.query('SELECT * FROM accounts WHERE email=$1 AND active', [email]);
    if (!(await matches(password, user?.password_digest)) || !user) fail(401, 'Check your email and password.');
    const raw = randomBytes(32).toString('hex');
    await tx(async c => {
      if (!(await c.query('SELECT id FROM accounts WHERE id=$1 AND active AND password_digest=$2 FOR SHARE', [user.id,user.password_digest])).rowCount) {
        fail(401, 'Account access changed. Sign in again.');
      }
      await c.query('DELETE FROM sessions WHERE digest=$1 OR expires<now()', [sessionDigest(req)]);
      await c.query("INSERT INTO sessions VALUES($1,$2,now()+interval '8 hours')", [digest(raw), user.id]);
      await recordAudit(c, user.id, req.requestId, 'Session started');
    });
    res.cookie('ops', raw, cookieOptions).json({ ok: true });
  });

  api.post('/recovery/request', async (req, res) => {
    const email = text(req.body.email).toLowerCase();
    await throttle('recovery:' + req.ip, 10);
    await db.query(
      `INSERT INTO recovery_requests(account)
       SELECT id FROM accounts WHERE email=$1 AND active
       ON CONFLICT(account) WHERE completed IS NULL DO NOTHING`, [email]);
    res.status(202).json({ message: 'If the account is active, your administrator can verify your identity and provide a recovery link.' });
  });

  api.post('/recovery/reset', async (req, res) => {
    await throttle('reset:' + req.ip, 20);
    const token = text(req.body.token, 64, 64);
    const password = text(req.body.password, 12, 128);
    const encoded = await passwordHash(password);
    await tx(async c => {
      const { rows: [found] } = await c.query(
        `SELECT t.digest,r.account,r.id FROM recovery_tokens t
         JOIN recovery_requests r ON r.id=t.request JOIN accounts a ON a.id=r.account
         WHERE t.digest=$1 AND t.used IS NULL AND t.expires>now()
         AND r.completed IS NULL AND a.active FOR UPDATE OF t,r,a`, [digest(token)]);
      if (!found) fail(400, 'Recovery link is invalid or expired.');
      await c.query('UPDATE accounts SET password_digest=$2,force_password_change=false WHERE id=$1', [found.account, encoded]);
      await c.query('UPDATE recovery_tokens SET used=now() WHERE request=$1', [found.id]);
      await c.query('UPDATE recovery_requests SET completed=now() WHERE id=$1', [found.id]);
      await c.query('DELETE FROM sessions WHERE account=$1', [found.account]);
      await recordAudit(c, found.account, req.requestId, 'Password recovered');
    });
    res.clearCookie('ops', { path: '/' }).json({ ok: true });
  });
}

export async function authenticate(req, res, next) {
  const { rows: [user] } = await db.query(
    `SELECT a.id,a.name,a.email,a.role,a.office,a.force_password_change FROM accounts a
     JOIN sessions s ON s.account=a.id WHERE a.active AND s.digest=$1 AND s.expires>now()`,
    [sessionDigest(req)]);
  if (!user) fail(401, 'Sign in to continue.');
  req.actor = user;
  req.authDigest = sessionDigest(req);
  if (user.force_password_change && !['/password', '/logout', '/desk'].includes(req.path)) {
    fail(403, 'Change your temporary password before continuing.');
  }
  next();
}

export function addAccountAuth(api) {
  api.post('/logout', async (req, res) => {
    await tx(async c => {
      await c.query('DELETE FROM sessions WHERE digest=$1', [sessionDigest(req)]);
      await recordAudit(c, req.actor.id, req.requestId, 'Session ended');
    });
    res.clearCookie('ops', { path: '/' }).json({ ok: true });
  });
  api.post('/password', async (req, res) => {
    await throttle('password-change:' + req.actor.id, 20);
    const current = text(req.body.current, 1, 128);
    const next = text(req.body.password, 12, 128);
    if (next === current) fail(400, 'Choose a different password.');
    const encoded = await passwordHash(next);
    await tx(async c => {
      const { rows: [user] } = await c.query('SELECT * FROM accounts WHERE id=$1 FOR UPDATE', [req.actor.id]);
      if (!user?.active || !(await c.query('SELECT 1 FROM sessions WHERE account=$1 AND digest=$2 AND expires>now()', [req.actor.id, req.authDigest])).rowCount) fail(401, 'Sign in again.');
      if (!(await matches(current, user.password_digest))) fail(400, 'Current password is incorrect.');
      await c.query('UPDATE accounts SET password_digest=$2,force_password_change=false WHERE id=$1', [user.id, encoded]);
      await c.query('DELETE FROM sessions WHERE account=$1', [user.id]);
      await c.query('UPDATE recovery_tokens SET used=now() WHERE used IS NULL AND request IN (SELECT id FROM recovery_requests WHERE account=$1 AND completed IS NULL)', [user.id]);
      await c.query('UPDATE recovery_requests SET completed=now() WHERE account=$1 AND completed IS NULL', [user.id]);
      await recordAudit(c, user.id, req.requestId, 'Password changed');
    });
    res.clearCookie('ops', { path: '/' }).json({ ok: true });
  });
}

export async function issueRecovery(req, res) {
  const id = identifier(req.params.id);
  const raw = randomBytes(32).toString('hex');
  await tx(async c => {
    const authorized = await c.query("SELECT 1 FROM accounts WHERE id=$1 AND active AND role='admin' FOR SHARE", [req.actor.id]);
    if (!authorized.rowCount || !(await c.query('SELECT 1 FROM sessions WHERE account=$1 AND digest=$2 AND expires>now()', [req.actor.id, req.authDigest])).rowCount) fail(403, 'Administrator access changed.');
    const { rows: [request] } = await c.query(
      `SELECT r.* FROM recovery_requests r JOIN accounts a ON a.id=r.account
       WHERE r.id=$1 AND r.completed IS NULL AND a.active FOR UPDATE OF r`, [id]);
    if (!request) fail(404, 'Recovery request is unavailable.');
    await c.query('UPDATE recovery_tokens SET used=now() WHERE request=$1 AND used IS NULL', [id]);
    await c.query("INSERT INTO recovery_tokens(digest,request,expires) VALUES($1,$2,now()+interval '15 minutes')", [digest(raw), id]);
    await c.query('UPDATE recovery_requests SET issued_by=$2 WHERE id=$1', [id, req.actor.id]);
    await recordAudit(c, req.actor.id, req.requestId, 'Recovery link issued', String(request.account));
  }, { actor: req.actor, requestId: req.requestId });
  res.json({ token: raw, expiresMinutes: 15 });
}

export async function recordAudit(client, actor, requestId, action, recordId = String(actor)) {
  await client.query(
    "INSERT INTO audit(actor,request_id,entity,record_id,action) VALUES($1,$2,'security',$3,$4)",
    [actor, requestId, recordId, action]);
}
