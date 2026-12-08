import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMonitor } from '../server/monitoring.js';

test('monitor maintains bounded recent metrics and redacted structured events',()=>{
 const logs=[];let clock=1000;
 const m=createMonitor({now:()=>clock,write:e=>logs.push(e),capacity:3});
 for(let i=1;i<=5;i++)m.record({method:'GET',route:'/tickets/:id',status:i===5?500:200,durationMs:i*10,requestId:'test-'+i,body:'secret'});
 clock=4000;
 const s=m.snapshot();
 assert.equal(s.requests,5);assert.equal(s.serverErrors,1);
 assert.deepEqual(s.recent,{count:3,serverErrors:1,p50Ms:40,p95Ms:50});
 assert.equal(s.uptimeSeconds,3);assert.equal(s.errors[0].requestId,'test-5');
 assert.ok(!JSON.stringify(logs).includes('secret'));
 for(let i=0;i<25;i++)m.record({method:'GET',route:'/unsafe?token=secret',status:503,durationMs:1,requestId:'id-'+i});
 assert.equal(m.snapshot().errors.length,20);
 assert.equal(m.snapshot().errors[0].route,'unmatched');
 assert.ok(!JSON.stringify(logs).includes('secret'));
});
test('background job tracks failures and recovery without logging error payloads',()=>{
 let time=1000;const m=createMonitor({now:()=>time,write:()=>{}});
 assert.equal(m.snapshot().jobs['sla-refresh'].state,'not-run');
 m.jobResult('sla-refresh',false);
 time=2000;m.jobResult('sla-refresh',true);
 const job=m.snapshot().jobs['sla-refresh'];
 assert.equal(job.state,'ok');assert.equal(job.failures,1);
 assert.equal(job.lastSuccess,new Date(time).toISOString());
});
