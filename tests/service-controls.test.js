import { test } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../server/store.js';

const base=process.env.TEST_URL||'http://127.0.0.1:8090/api/';
async function login(role){
 const result=await fetch(base+'login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:role+'@gulfops.example',password:process.env.SEED_PASSWORD})});
 assert.equal(result.status,200);
 const cookie=result.headers.get('set-cookie').split(';')[0];
 return async(path,body,expected=200)=>{
  const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{cookie,...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  const data=await response.json();
  assert.equal(response.status,expected,path+': '+JSON.stringify(data));
  return data;
 };
}
test('service policies, deadline alerts and audit protection',async t=>{
 const admin=await login('admin'),employee=await login('employee');
 const original=await admin('desk');
 const policies=original.policies.map(({priority,response_minutes,resolution_minutes})=>({priority,response_minutes,resolution_minutes}));
 let ticket;
 try{
  await t.test('invalid request bodies are sanitized and never cached',async()=>{
   const response=await fetch(base+'login',{method:'POST',headers:{'content-type':'application/json'},body:'{"password":"synthetic-private-marker",oops}'});
   assert.equal(response.status,400);
   assert.equal(response.headers.get('cache-control'),'no-store');
   assert.ok(response.headers.get('x-request-id'));
   assert.ok(!(await response.text()).includes('synthetic-private-marker'));
   const foreign=await fetch(base+'login',{method:'POST',headers:{'content-type':'application/json',origin:'https://invalid.example'},body:'{}'});
   assert.equal(foreign.status,403);
  });
  await t.test('monitoring is restricted to administrators',async()=>{
   assert.equal((await fetch(base+'live')).status,200);
   assert.equal((await fetch(base+'monitoring')).status,401);
   await employee('monitoring',undefined,403);
   const snapshot=await admin('monitoring');
   assert.ok(snapshot.requests>=1);
   assert.ok(Number.isInteger(snapshot.serverErrors));
   assert.ok(snapshot.databasePool.total>=0);
   assert.ok(snapshot.memory.rssBytes>0);
   assert.ok(snapshot.jobs['sla-refresh']);
   assert.ok(snapshot.errors.length<=20);
   assert.equal(Object.hasOwn(snapshot,'password'),false);
  });
  await t.test('compact workspace keeps necessary data and omits paginated history',async()=>{
   for(const call of [admin,employee]){
    const full=await call('desk');
    const compact=await call('desk?view=compact');
    for(const key of ['user','people','assets','requests','solutions','calendar','policies','recovery']) assert.deepEqual(compact[key],full[key],key);
    assert.deepEqual(compact.tickets,[]);
    assert.deepEqual(compact.history,[]);
    assert.deepEqual(compact.recurring,[]);
    assert.equal(compact.stats,null);
   }
  });
  await t.test('invalid and unauthorized policy edits are rejected',async()=>{
   await employee('sla',{calendar:original.calendar,policies},403);
   await admin('sla',{calendar:{...original.calendar,weekdays:[]},policies},400);
   await admin('sla',{calendar:original.calendar,policies:policies.map(p=>({...p,response_minutes:0}))},400);
   await admin('sla',{calendar:original.calendar,policies:[null,...policies.slice(1)]},400);
   await admin('sla',{calendar:{...original.calendar,timezone:null},policies},400);
   await admin('sla',{calendar:{...original.calendar,weekdays:[1],start_minute:540,end_minute:541},policies},400);
   await employee('tickets?from=2026-12-02&to=2026-12-01',undefined,400);
   await admin('reports?from=2026-12-02&to=2026-12-01',undefined,400);
  });
  await t.test('calendar edits affect new tickets while preserving old deadlines',async()=>{
   const before=await employee('tickets',{title:'QA service calendar snapshot',details:'Calendar snapshot should survive future changes.',category:'Software',priority:'P3'},201);
   const old=(await employee('tickets/'+before.id)).ticket;
   await admin('sla',{calendar:{...original.calendar,name:'QA revised calendar'},policies});
   ticket=await employee('tickets',{title:'QA deadline notifications',details:'Synthetic incident used for a service deadline alert test.',category:'Software',priority:'P3'},201);
   const current=(await employee('tickets/'+ticket.id)).ticket;
   assert.equal(current.calendar_snapshot.name,'QA revised calendar');
   const unchanged=(await employee('tickets/'+before.id)).ticket;
   assert.equal(unchanged.calendar_snapshot.name,old.calendar_snapshot.name);
   assert.equal(unchanged.due,old.due);
  });
  await t.test('overdue and at-risk alerts persist once and remain account scoped',async()=>{
   const client=await db.connect();
   try{
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.request_id','synthetic-deadline-test',true)");
    await client.query("UPDATE incidents SET response_due=now()-interval '5 minutes',due=now()+interval '30 minutes' WHERE id=$1 AND title='QA deadline notifications'",[ticket.id]);
    await client.query('COMMIT');
   }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
   const first=await admin('desk');
   const alerts=first.notifications.filter(n=>n.incident===ticket.id);
   assert.ok(alerts.some(n=>n.kind==='response_breach'));
   assert.ok(alerts.some(n=>n.kind==='resolution_warning'));
   const second=await admin('desk');
   assert.equal(second.notifications.filter(n=>n.incident===ticket.id).length,alerts.length);
   const id=alerts[0].id;
   await employee('notifications/'+id+'/read',{});
   assert.equal((await admin('desk')).notifications.find(n=>n.id===id).read_at,null);
   await admin('notifications/'+id+'/read',{});
   assert.ok((await admin('desk')).notifications.find(n=>n.id===id).read_at);
  });
  await t.test('audit rows cannot be edited or deleted through normal SQL',async()=>{
   const row=(await db.query('SELECT id FROM audit LIMIT 1')).rows[0];
   await assert.rejects(db.query("UPDATE audit SET action='tamper' WHERE id=$1",[row.id]),/append only/);
   await assert.rejects(db.query('DELETE FROM audit WHERE id=$1',[row.id]),/append only/);
  });
 }finally{
  await admin('sla',{calendar:original.calendar,policies});
  if(ticket){
   const path='tickets/'+ticket.id+'/work';
   await admin(path,{action:'Assign',owner:3});
   await admin(path,{action:'Investigate'});
   await admin(path,{action:'Resolve',cause:'Synthetic deadline test',note:'Concluded the controlled deadline alert test.'});
   await admin(path,{action:'Close'});
  }
  await db.end();
 }
});
