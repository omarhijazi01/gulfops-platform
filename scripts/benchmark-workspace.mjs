import { buildWorkspace } from '../server/workspace.js';

async function benchmarkWorkspace(build) {
  const user={id:3,name:'Hala',role:'admin',office:'Doha'};
  const tickets=Array.from({length:1000},(_,i)=>({id:i+1,title:'Synthetic incident '+(i+1),details:'Synthetic support details. '.repeat(8),category:'Software',priority:'P3',requester:1,owner:2,state:'Closed',opened:'2026-11-29T07:00:00Z',response_due:'2026-11-29T09:00:00Z',due:'2026-11-29T14:00:00Z',responded:'2026-11-29T08:00:00Z',resolved:'2026-11-29T11:00:00Z',cause:'Synthetic cause',version:4,calendar_snapshot:null,requester_name:'Noor',office:'Dubai',owner_name:'Rami'}));
  const history=tickets.flatMap(t=>Array.from({length:5},(_,i)=>({id:(t.id-1)*5+i+1,incident:t.id,actor:2,action:'Synthetic event',note:'Synthetic operational history. '.repeat(3),at:'2026-11-29T08:00:00Z',name:'Rami'})));
  const shared={assets:[{id:1,tag:'DEMO-1'}],people:[{id:3,name:'Hala',role:'admin'}],requests:[],solutions:[{id:1,title:'Demo',body:'Demo solution'}],calendar:[{id:1,name:'Test calendar'}],policies:[{priority:'P3',response_minutes:240}],notifications:[],recovery:[]};
  async function sample(compact) {
    let queries=0;
    const rows=async sql=>{
      queries++;
      if(sql.includes('SELECT i.*'))return tickets;
      if(sql.includes('SELECT h.*'))return history;
      if(sql.includes('SELECT count(*)'))return [{overdue:'0',minutes:'60',replies:'1000'}];
      if(sql.includes('SELECT lower(cause)'))return [{cause:'synthetic cause',total:'1000'}];
      for(const [needle,key] of [['FROM assets','assets'],['FROM accounts','people'],['FROM requests','requests'],['FROM solutions','solutions'],['FROM calendars','calendar'],['FROM sla_policies','policies'],['FROM notifications','notifications'],['FROM recovery_requests','recovery']])if(sql.includes(needle))return shared[key];
      throw Error('Unexpected query '+sql);
    };
    const payload=await build(user,rows,compact);
    return {queries,bytes:JSON.stringify(payload).length,payload};
  }
  const before=await sample(false),after=await sample(true);
  if(before.queries!==12||after.queries!==8||before.payload.tickets.length!==1000||before.payload.history.length!==5000||after.payload.tickets.length||after.payload.history.length)throw Error('Workspace comparison failed');
  for(const key of ['user','assets','people','requests','solutions','calendar','policies','notifications','recovery'])if(JSON.stringify(before.payload[key])!==JSON.stringify(after.payload[key]))throw Error('Unexpected changed field '+key);
  return {fixture:{incidents:1000,historyEvents:5000,role:'admin'},before:{queries:before.queries,jsonBytes:before.bytes},after:{queries:after.queries,jsonBytes:after.bytes},reductionPercent:Math.round((1-after.bytes/before.bytes)*10000)/100};
}

console.log(JSON.stringify(await benchmarkWorkspace(buildWorkspace), null, 2));
