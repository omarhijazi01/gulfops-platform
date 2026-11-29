import {test} from 'node:test';
import assert from 'node:assert/strict';
const base=process.env.TEST_URL||'http://127.0.0.1:8080/api/';
async function client(role){
 const response=await fetch(base+'login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:role+'@gulfops.example',password:process.env.SEED_PASSWORD})});
 assert.equal(response.status,200);
 const cookie=response.headers.get('set-cookie').split(';')[0];
 return async(path,body)=>{
  const r=await fetch(base+path,{method:body?'POST':'GET',headers:{cookie,...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  return {status:r.status,data:await r.json().catch(()=>null)};
 };
}
test('authenticated employee to agent to admin lifecycle against PostgreSQL',async()=>{
 assert.equal((await fetch(base+'desk')).status,401);
 const employee=await client('employee'),agent=await client('agent'),admin=await client('admin');
 assert.equal((await employee('assets',{tag:'forbidden',model:'blocked'})).status,403);
 const created=await employee('tickets',{title:'Workflow verification '+Date.now(),details:'Synthetic workflow verification against PostgreSQL.',category:'Software',priority:'P3'});
 assert.equal(created.status,201);
 const path='tickets/'+created.data.id+'/work';
 assert.equal((await employee(path,{action:'Assign',owner:2})).status,403);
 assert.equal((await agent(path,{action:'Close'})).status,403);
 assert.equal((await agent(path,{action:'Assign',owner:2})).status,200);
 assert.equal((await agent(path,{action:'Investigate'})).status,200);
 assert.equal((await agent(path,{action:'Reply',note:'Investigating the reported application failure.'})).status,200);
 assert.equal((await agent(path,{action:'Escalate',owner:3,note:'Application configuration requires administrator review.'})).status,200);
 assert.equal((await agent(path,{action:'Resolve',cause:'Config',note:'Blocked owner test'})).status,403);
 assert.equal((await admin(path,{action:'Resolve',cause:'Missing application role',note:'Assigned the approved role and confirmed access.'})).status,200);
 assert.equal((await admin(path,{action:'Close'})).status,200);
 const desk=(await employee('desk')).data;
 assert.equal(desk.tickets.find(t=>t.id===created.data.id).state,'Closed');
 assert.equal(desk.people.length,0);
 assert.equal(desk.history.filter(h=>h.incident===created.data.id).length,7);
 assert.ok((await admin('desk')).data.stats.minutes!==null);
});
