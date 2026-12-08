import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { decryptBackup } from '../server/backup.js';
import { businessMinutesBetween } from '../server/sla.js';

const base = process.env.TEST_URL || 'http://127.0.0.1:8090/api/';
const marker = 'upgrade-' + randomBytes(6).toString('hex');
const password = 'Initial-' + randomBytes(18).toString('hex');

async function session(email, password) {
  const response = await fetch(base + 'login', {
    method: 'POST', headers: { 'content-type':'application/json' }, body: JSON.stringify({email,password}),
  });
  assert.equal(response.status,200);
  const cookie = response.headers.get('set-cookie').split(';')[0];
  return {
    cookie,
    async call(path, body, status=200) {
      const response=await fetch(base+path,{
        method:body===undefined?'GET':'POST',
        headers:{cookie,...(body===undefined?{}:{'content-type':'application/json'})},
        body:body===undefined?undefined:JSON.stringify(body),
      });
      const type=response.headers.get('content-type')||'';
      const data=type.includes('application/json')?await response.json():Buffer.from(await response.arrayBuffer());
      assert.equal(response.status,status,path+': '+(type.includes('json')?JSON.stringify(data):'binary response'));
      return data;
    },
  };
}
test('portfolio upgrade features, security boundaries and backup contents',async t=>{
  const admin=await session('admin@gulfops.example',process.env.SEED_PASSWORD);
  const agent=await session('agent@gulfops.example',process.env.SEED_PASSWORD);
  const employee=await session('employee@gulfops.example',process.env.SEED_PASSWORD);
  let userId, user, first, second, attachmentId, resetToken, archive;
  const nextPassword='Changed-'+randomBytes(18).toString('hex');
  const recoveredPassword='Recovered-'+randomBytes(18).toString('hex');
  await t.test('security headers, origin enforcement and JSON validation',async()=>{
    const health=await fetch(base+'health');
    assert.match(health.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    assert.equal(health.headers.get('x-content-type-options'),'nosniff');
    const cross=await fetch(base+'tickets',{method:'POST',headers:{cookie:employee.cookie,'content-type':'application/json',origin:'https://foreign.example'},body:'{}'});
    assert.equal(cross.status,403);
    const wrongType=await fetch(base+'tickets',{method:'POST',headers:{cookie:employee.cookie,'content-type':'text/plain'},body:'{}'});
    assert.equal(wrongType.status,415);
    const malformed=await fetch(base+'tickets',{method:'POST',headers:{cookie:employee.cookie,'content-type':'application/json'},body:'{bad'});
    assert.equal(malformed.status,400);
    await employee.call('tickets',[],400);
  });
  await t.test('temporary passwords enforce first-use change and revoke existing sessions',async()=>{
    const email=marker+'@example.test';
    await admin.call('people',{name:'QA '+marker,email,office:'QA Branch',role:'employee',password,force_password_change:true},201);
    const desk=await admin.call('desk');
    userId=desk.people.find(p=>p.email===email).id;
    await admin.call('requests',{person:userId,kind:'Onboard'},201);
    const pending=(await admin.call('desk')).requests.find(r=>r.person===userId&&!r.finished);
    await admin.call('requests/'+pending.id+'/finish',{});
    user=await session(email,password);
    const other=await session(email,password);
    assert.equal((await user.call('desk')).user.force_password_change,true);
    await user.call('tickets',undefined,403);
    await user.call('password',{current:'incorrect',password:nextPassword},400);
    await user.call('password',{current:password,password:nextPassword});
    await user.call('desk',undefined,401);
    await other.call('desk',undefined,401);
    user=await session(email,nextPassword);
    assert.equal((await user.call('desk')).user.force_password_change,false);
  });
  await t.test('business-hour deadlines, server filters, pagination and ID privacy',async()=>{
    first=await user.call('tickets',{title:marker+' private ticket',details:'Test business service targets, replies and files.',category:'Network',priority:'P2'},201);
    second=await employee.call('tickets',{title:marker+' other ticket',details:'Another employee should have an independent view.',category:'Hardware',priority:'P4'},201);
    const detail=await user.call('tickets/'+first.id);
    assert.equal(businessMinutesBetween(detail.ticket.opened,detail.ticket.response_due,detail.ticket.calendar_snapshot),60);
    assert.equal(businessMinutesBetween(detail.ticket.opened,detail.ticket.due,detail.ticket.calendar_snapshot),480);
    await employee.call('tickets/'+first.id,undefined,404);
    await user.call('tickets/'+second.id,undefined,404);
    const page=await agent.call('tickets?search='+marker+'&priority=P2&category=Network&state=New&owner=none&size=1');
    assert.equal(page.total,1);
    assert.equal(page.tickets[0].id,first.id);
    const byRef=await agent.call('tickets?search=INC-'+first.id);
    assert.ok(byRef.tickets.some(item=>item.id===first.id));
    await agent.call('tickets?state=Unknown',undefined,400);
    await agent.call('tickets?from=2026-02-30',undefined,400);
  });
  await t.test('public comments, internal notes and response clocks',async()=>{
    await user.call('tickets/'+first.id+'/comments',{body:'Employee has supplied additional details.'},201);
    await user.call('tickets/'+first.id+'/comments',{body:'Forbidden private note.',private:true},403);
    await agent.call('tickets/'+first.id+'/comments',{body:'Internal investigation secret '+marker,private:true},201);
    let detail=await user.call('tickets/'+first.id);
    assert.ok(!detail.comments.some(c=>c.private));
    assert.equal(detail.ticket.responded,null);
    await agent.call('tickets/'+first.id+'/comments',{body:'We are investigating the network issue.',private:false},201);
    detail=await user.call('tickets/'+first.id);
    assert.ok(detail.ticket.responded);
    assert.ok(detail.comments.some(c=>c.body.includes('investigating')));
    assert.ok((await agent.call('tickets/'+first.id)).comments.some(c=>c.private));
  });
  await t.test('attachments enforce signatures, authorization and five-file limit',async()=>{
    const path='tickets/'+first.id+'/attachments';
    const content=Buffer.from('Synthetic support evidence\n').toString('base64');
    await user.call(path,{filename:'evidence.txt',mime:'text/plain',content},201);
    const detail=await user.call('tickets/'+first.id);
    attachmentId=detail.attachments[0].id;
    assert.equal((await user.call('attachments/'+attachmentId)).toString(),'Synthetic support evidence\n');
    await employee.call('attachments/'+attachmentId,undefined,404);
    await user.call(path,{filename:'bad.png',mime:'image/png',content},400);
    await user.call(path,{filename:'bad.html',mime:'text/html',content},400);
    await user.call(path,{filename:'../escape.txt',mime:'text/plain',content},400);
    await user.call(path,{filename:'bad.txt',mime:'text/plain',content:'invalid!'},400);
    const oversized=Buffer.alloc(1048577,65).toString('base64');
    await user.call(path,{filename:'large.txt',mime:'text/plain',content:oversized},413);
    for(let i=0;i<4;i++)await user.call(path,{filename:'note-'+i+'.txt',mime:'text/plain',content},201);
    await user.call(path,{filename:'sixth.txt',mime:'text/plain',content},409);
  });
  await t.test('concurrent writes, stale edits, waiting and reopening',async()=>{
    const path='tickets/'+first.id+'/work';
    const initial=(await agent.call('tickets/'+first.id)).ticket;
    const send=async()=>{
        const r=await fetch(base+path,{method:'POST',headers:{cookie:agent.cookie,'content-type':'application/json'},body:JSON.stringify({action:'Assign',owner:2,version:initial.version})});
        return r.status;
    };
    const results=await Promise.all([send(),send()]);
    assert.deepEqual(results.sort(),[200,409]);
    await agent.call(path,{action:'Investigate'});
    await agent.call(path,{action:'Wait',note:'Waiting for employee connectivity details.'});
    assert.equal((await agent.call('tickets/'+first.id)).ticket.state,'Waiting');
    await agent.call(path,{action:'Resolve',cause:'QA network mapping',note:'Corrected configuration and verified access.'});
    await agent.call(path,{action:'Reopen',note:'Employee reports the issue returned.'});
    const reopened=(await agent.call('tickets/'+first.id)).ticket;
    assert.equal(reopened.resolved,null);
    assert.equal(reopened.cause,null);
    await agent.call(path,{action:'Resolve',cause:'QA network mapping',note:'Final verified configuration fix.'});
    await agent.call(path,{action:'Close'});
  });
  await t.test('administrator-mediated recovery is single-use and revokes sessions',async()=>{
    const response=await fetch(base+'recovery/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:marker+'@example.test'})});
    assert.equal(response.status,202);
    const desk=await admin.call('desk');
    const pending=desk.recovery.find(r=>r.email===marker+'@example.test');
    assert.ok(pending);
    await employee.call('recovery/'+pending.id+'/issue',{},403);
    const issued=await admin.call('recovery/'+pending.id+'/issue',{});
    resetToken=issued.token;
    const reset=await fetch(base+'recovery/reset',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:resetToken,password:recoveredPassword})});
    assert.equal(reset.status,200);
    await user.call('desk',undefined,401);
    const reuse=await fetch(base+'recovery/reset',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:resetToken,password:nextPassword})});
    assert.equal(reuse.status,400);
    user=await session(marker+'@example.test',recoveredPassword);
    const secondRequest=await fetch(base+'recovery/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:marker+'@example.test'})});
    assert.equal(secondRequest.status,202);
    const nextRequest=(await admin.call('desk')).recovery.find(r=>r.email===marker+'@example.test');
    const stale=await admin.call('recovery/'+nextRequest.id+'/issue',{});
    await user.call('password',{current:recoveredPassword,password:nextPassword});
    const rejected=await fetch(base+'recovery/reset',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:stale.token,password:recoveredPassword})});
    assert.equal(rejected.status,400);
    user=await session(marker+'@example.test',nextPassword);
  });
  await t.test('audit coverage, privacy and report export',async()=>{
    await employee.call('audit',undefined,403);
    await agent.call('audit',undefined,403);
    const audit=await admin.call('audit?entity=comments');
    assert.ok(audit.events.some(e=>e.actor&&e.request_id));
    const accounts=await admin.call('audit?entity=accounts');
    assert.ok(!JSON.stringify(accounts).includes('password_digest'));
    const report=await admin.call('reports');
    assert.ok(report.total>0);
    assert.ok(report.responded>0);
    assert.ok(report.responseAttainment!==null);
    await employee.call('reports',undefined,403);
    await agent.call('reports?from=2026-12-01&to=2026-11-01',undefined,400);
    const exported=await agent.call('reports/export');
    assert.match(exported.toString(),/Reference/);
    assert.match(exported.toString(),new RegExp(marker));
  });
  await t.test('backup is encrypted, authenticated and excludes access tokens',async()=>{
    await employee.call('backups',{passphrase:'backup-test-passphrase'},403);
    archive=await admin.call('backups',{passphrase:'backup-test-passphrase-2026'});
    await assert.rejects(decryptBackup(archive,'incorrect-passphrase'));
    const decoded=await decryptBackup(archive,'backup-test-passphrase-2026');
    assert.ok(decoded.tables.attachments.some(a=>a.id===attachmentId));
    assert.equal(decoded.tables.sessions,undefined);
    assert.equal(decoded.tables.recovery_tokens,undefined);
    assert.ok(!archive.toString().includes(resetToken));
    assert.ok(decoded.tables.audit.some(a=>a.action==='Encrypted backup exported'));
  });
});
