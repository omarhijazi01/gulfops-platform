import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { businessMinutesBetween } from '../server/sla.js';

const base = process.env.TEST_URL || 'http://127.0.0.1:8080/api/';
const suffix = Date.now().toString(36);
const email = 'qa-' + suffix + '@example.test';
const password = randomBytes(24).toString('base64url');

async function login(email, password, expected = 200) {
  const response = await fetch(base + 'login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, expected, 'login result for ' + email);
  const cookie = response.headers.get('set-cookie');
  if (expected !== 200) return null;
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Strict/i);
  if (base.startsWith('https:')) assert.match(cookie, /Secure/i);
  return async (path, body, expected = 200) => {
    const response = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { cookie: cookie.split(';')[0], ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await response.json().catch(() => null);
    assert.equal(response.status, expected, path + ': ' + JSON.stringify(payload));
    return payload;
  };
}

test('live platform operations and access boundaries', async (t) => {
  const employee = await login('employee@gulfops.example', process.env.SEED_PASSWORD);
  const agent = await login('agent@gulfops.example', process.env.SEED_PASSWORD);
  const admin = await login('admin@gulfops.example', process.env.SEED_PASSWORD);
  let person, request, asset, newcomer, incident;

  await t.test('authentication, validation and role restrictions', async () => {
    assert.equal((await fetch(base + 'desk')).status, 401);
    await login('employee@gulfops.example', 'invalid-password', 401);
    await employee('people', { name: 'Denied' }, 403);
    await employee('solutions', { title: 'Denied', body: 'Denied test payload' }, 403);
    await agent('assets', { tag: 'Denied', model: 'Denied' }, 403);
    await agent('requests', { person: 1, kind: 'Offboard' }, 403);
    await employee('tickets', { title: 'x', details: 'x', category: 'Software', priority: 'P3' }, 400);
    await employee('tickets', { title: 'Invalid priority', details: 'Enough description text', category: 'Software', priority: 'P9' }, 400);
    await agent('tickets/not-a-number/work', { action: 'Reply', note: 'test' }, 400);
    await agent('tickets/2147483647/work', { action: 'Reply', note: 'test' }, 404);
  });

  await t.test('onboard new account and preserve employee isolation', async () => {
    const account = { name: 'QA Employee ' + suffix, email, office: 'QA Branch', role: 'employee', password };
    await admin('people', account, 201);
    await admin('people', account, 409);
    await login(email, password, 401);
    const desk = await admin('desk');
    person = desk.people.find(p => p.email === email);
    assert.equal(person.active, false);
    assert.equal(person.password_digest, undefined);
    await admin('requests', { person: person.id, kind: 'Onboard' }, 201);
    await admin('requests', { person: person.id, kind: 'Onboard' }, 409);
    request = (await admin('desk')).requests.find(r => r.person === person.id && !r.finished);
    await admin('requests/' + request.id + '/finish', {});
    await admin('requests/' + request.id + '/finish', {}, 409);
    newcomer = await login(email, password);
    const ownDesk = await newcomer('desk');
    assert.equal(ownDesk.user.id, person.id);
    assert.deepEqual(ownDesk.tickets, []);
    assert.deepEqual(ownDesk.history, []);
    assert.deepEqual(ownDesk.people, []);
    assert.equal(ownDesk.stats, null);
    incident = await newcomer('tickets', {
      title: 'QA isolated incident ' + suffix,
      details: 'Synthetic incident for permission and lifecycle testing.',
      category: 'Access', priority: 'P1',
    }, 201);
    const ownTicket = (await newcomer('desk')).tickets.find(x => x.id === incident.id);
    assert.equal(ownTicket.requester, person.id);
    assert.ok(Math.abs(businessMinutesBetween(ownTicket.opened,ownTicket.due,ownTicket.calendar_snapshot) - 240) < 0.1);
    assert.ok(!(await employee('desk')).tickets.some(x => x.id === incident.id));
  });

  await t.test('asset custody, validation and employee visibility', async () => {
    const record = { tag: 'QA-' + suffix, model: 'Synthetic test workstation' };
    await admin('assets', record, 201);
    await admin('assets', record, 409);
    asset = (await admin('desk')).assets.find(x => x.tag === record.tag);
    await admin('assets/' + asset.id + '/custody', { person: person.id });
    assert.ok((await newcomer('desk')).assets.some(x => x.id === asset.id));
    assert.ok(!(await employee('desk')).assets.some(x => x.id === asset.id));
    await admin('assets/' + asset.id + '/custody', { person: 2147483647 }, 400);
    assert.equal((await admin('desk')).assets.find(x => x.id === asset.id).holder, person.id);
  });

  await t.test('resolution requires root cause, records replies and rejects invalid transitions', async () => {
    const path = 'tickets/' + incident.id + '/work';
    const before = (await admin('desk')).history.filter(h => h.incident === incident.id).length;
    await agent(path, { action: 'Assign', owner: person.id }, 400);
    assert.equal((await admin('desk')).history.filter(h => h.incident === incident.id).length, before);
    await agent(path, { action: 'Assign', owner: 2 });
    await agent(path, { action: 'Resolve', cause: 'Early', note: 'Should reject early resolution.' }, 409);
    await agent(path, { action: 'Investigate' });
    await agent(path, { action: 'Resolve', cause: '', note: 'Missing cause must fail.' }, 400);
    await agent(path, { action: 'Reply', note: 'Checking account provisioning and application permissions.' });
    await agent(path, { action: 'Reply', note: 'Additional investigation update.' });
    await agent(path, { action: 'Escalate', owner: 2, note: 'Same owner must fail.' }, 409);
    await agent(path, { action: 'Escalate', owner: 3, note: 'Administrator must review role mapping.' });
    await agent(path, { action: 'Reply', note: 'Former owner must be rejected.' }, 403);
    await admin(path, { action: 'Resolve', cause: 'QA role mapping', note: 'Mapped approved role and verified access.' });
    const resolved = (await admin('desk')).tickets.find(x => x.id === incident.id);
    assert.equal(resolved.cause, 'QA role mapping');
    assert.ok(resolved.responded && resolved.resolved);
    await admin(path, { action: 'Close' });
    await admin(path, { action: 'Investigate' }, 409);
    await admin(path, { action: 'Assign', owner: 2 }, 409);
    const closed = (await newcomer('desk')).tickets.find(x => x.id === incident.id);
    assert.equal(closed.state, 'Closed');
    assert.equal(closed.responded, resolved.responded);
  });

  await t.test('knowledge publication and performance data', async () => {
    await agent('solutions', { title: 'QA solution ' + suffix, body: 'Verify application access after assigning the approved role.' }, 201);
    assert.ok((await newcomer('desk')).solutions.some(s => s.title === 'QA solution ' + suffix));
    const desk = await admin('desk');
    assert.ok(Number.isFinite(Number(desk.stats.minutes)));
    assert.ok(Number(desk.stats.replies) > 0);
    const responded = desk.tickets.filter(ticket => ticket.responded);
    const average = responded.reduce((sum, ticket) =>
      sum + (Date.parse(ticket.responded) - Date.parse(ticket.opened)) / 60000, 0) / responded.length;
    assert.equal(Number(desk.stats.replies), responded.length);
    assert.ok(Math.abs(Number(desk.stats.minutes) - average) <= 0.051);
    const overdue = desk.tickets.filter(ticket => !ticket.resolved && Date.parse(ticket.due) < Date.now());
    assert.equal(Number(desk.stats.overdue), overdue.length);
    assert.ok(desk.history.some(h => h.incident === incident.id && h.action === 'Escalate'));
  });

  await t.test('offboarding revokes sessions and returns assigned assets', async () => {
    await admin('requests', { person: person.id, kind: 'Offboard' }, 201);
    const pending = (await admin('desk')).requests.find(r => r.person === person.id && !r.finished);
    await admin('requests/' + pending.id + '/finish', {});
    await newcomer('desk', undefined, 401);
    await login(email, password, 401);
    const desk = await admin('desk');
    assert.equal(desk.people.find(p => p.id === person.id).active, false);
    assert.equal(desk.assets.find(a => a.id === asset.id).holder, null);
    assert.ok(desk.requests.find(r => r.id === pending.id).finished_by);
    await admin('assets/' + asset.id + '/custody', { person: person.id }, 400);
    await admin('requests', { person: person.id, kind: 'Offboard' }, 409);
  });

  await t.test('logout invalidates the stored session', async () => {
    const temporary = await login('employee@gulfops.example', process.env.SEED_PASSWORD);
    await temporary('logout', {});
    await temporary('desk', undefined, 401);
  });
});
