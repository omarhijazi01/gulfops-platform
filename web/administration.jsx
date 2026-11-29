import React, { useEffect, useState } from 'react';
import { request, when, download } from './api';
import { Field, Form, Modal, Badge, Empty, Notice, Metric, Bars } from './ui';

export function Assets({ data, user, changed }) {
  const [search,setSearch]=useState(''),[create,setCreate]=useState(false);
  const people=data.people.filter(p=>p.active);
  const admin=user.role==='admin';
  const assets=data.assets.filter(a=>(a.tag+' '+a.model+' '+(a.name||'In stock')+' '+(a.serial||'')).toLowerCase().includes(search.toLowerCase()));
  return <>
    <div className="page-title"><div><p className="eyebrow">COMPANY INVENTORY</p><h1>{user.role==='employee'?'My equipment':'IT assets'}</h1><p className="muted">Track devices and their current custody.</p></div>{admin&&<button className="primary" onClick={()=>setCreate(true)}>Register device</button>}</div>
    <div className="search-line"><Field name="search" label="Find equipment" optional placeholder="Tag, model, serial or employee" value={search} onChange={e=>setSearch(e.target.value)}/></div>
    <div className="cards">{assets.map(asset=><section className="panel" key={asset.id}><div className="card-title"><Badge tone="blue">{asset.kind}</Badge><Badge tone={asset.holder?'green':''}>{asset.holder?'Assigned':'In stock'}</Badge></div><h2>{asset.tag}</h2><p>{asset.model}</p><dl><dt>Serial number</dt><dd>{asset.serial||'—'}</dd><dt>Warranty through</dt><dd>{asset.warranty?.slice(0,10)||'—'}</dd><dt>Assigned employee</dt><dd>{asset.name||'In stock'}</dd></dl>{asset.notes&&<p>{asset.notes}</p>}
      {admin&&<Form key={asset.id+'-'+asset.holder} submit="Update custody" reset={false} onSubmit={async v=>{
        await request('assets/'+asset.id+'/custody',{person:v.person==='stock'?null:Number(v.person)});await changed('Custody updated');
      }}><Field name="person" label="Assign equipment" defaultValue={asset.holder||'stock'} options={[[ 'stock','Return to stock'],...people.map(p=>[p.id,p.name])]}/></Form>}</section>)}</div>
    {!assets.length&&<Empty title="No matching equipment">Assigned devices appear here when custody is recorded.</Empty>}
    {create&&<Modal title="Register a company asset" close={()=>setCreate(false)}><Form submit="Register device" onSubmit={async v=>{await request('assets',v);setCreate(false);await changed('Asset registered');}}><div className="two-columns"><Field name="tag" label="Asset tag" maxLength={120}/><Field name="kind" label="Equipment type" options={['Laptop','Desktop','Phone','Monitor','Network device','Other']}/></div><Field name="model" label="Manufacturer and model"/><div className="two-columns"><Field name="serial" label="Serial number" optional/><Field name="warranty" label="Warranty through" type="date" optional/></div><Field name="notes" label="Equipment notes" type="textarea" optional maxLength={1000}/></Form></Modal>}
  </>;
}

export function Knowledge({ data, user, changed }) {
  const [search,setSearch]=useState(''),[create,setCreate]=useState(false);
  const articles=data.solutions.filter(a=>(a.title+' '+a.body).toLowerCase().includes(search.toLowerCase()));
  return <><div className="page-title"><div><p className="eyebrow">SHARED SOLUTIONS</p><h1>Knowledge base</h1><p className="muted">Find investigation steps and documented fixes.</p></div>{user.role!=='employee'&&<button className="primary" onClick={()=>setCreate(true)}>Publish solution</button>}</div>
    <div className="search-line"><Field name="search" label="Search knowledge" optional value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search titles and solution text"/></div>
    <div className="cards">{articles.map(article=><article className="panel" key={article.id}><Badge tone="green">Published solution</Badge><h2>{article.title}</h2><p className="pre">{article.body}</p></article>)}</div>{!articles.length&&<Empty title="No matching solutions">Try a different search.</Empty>}
    {create&&<Modal title="Publish a solution" close={()=>setCreate(false)}><Form submit="Publish solution" onSubmit={async v=>{await request('solutions',v);setCreate(false);await changed('Solution published');}}><Field name="title" label="Title" minLength={3}/><Field name="body" label="Investigation steps and solution" type="textarea" minLength={10} maxLength={4000}/></Form></Modal>}
  </>;
}

export function People({ data, user, changed }) {
  const [search,setSearch]=useState(''),[create,setCreate]=useState(false),[edit,setEdit]=useState(null),[link,setLink]=useState('');
  const people=data.people.filter(p=>(p.name+' '+p.email+' '+p.office+' '+p.role).toLowerCase().includes(search.toLowerCase()));
  return <><div className="page-title"><div><p className="eyebrow">ACCESS AND EMPLOYEE LIFECYCLE</p><h1>People and access</h1><p className="muted">Manage accounts, role changes and joiner or leaver requests.</p></div><button className="primary" onClick={()=>setCreate(true)}>Create account</button></div>
    <section className="panel"><div className="panel-title"><h2>Account directory</h2><Field name="search" label="Find a person" optional value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="table-scroll"><table><thead><tr><th>Employee</th><th>Branch</th><th>Role</th><th>Account</th><th>Manage</th></tr></thead><tbody>{people.map(p=><tr key={p.id}><td><strong>{p.name}</strong><small className="block muted">{p.email}</small></td><td>{p.office}</td><td>{p.role}</td><td><Badge tone={p.active?'green':''}>{p.active?'Active':'Inactive'}</Badge>{p.force_password_change&&<small className="block muted">Password change required</small>}</td><td><button onClick={()=>setEdit(p)}>Edit profile</button></td></tr>)}</tbody></table></div></section>
    <div className="two-columns">{['Onboard','Offboard'].map(kind=>{
      const eligible=data.people.filter(p=>p.active===(kind==='Offboard')&&p.id!==user.id);
      return <section className="panel" key={kind}><h2>{kind==='Onboard'?'Activate a new employee':'Offboard an employee'}</h2><p className="muted">{kind==='Onboard'?'Create an onboarding request, then complete it after reviewing access.':'Completion revokes sessions and returns equipment. Active assigned incidents must be reassigned first.'}</p>{eligible.length?<Form submit={'Request '+kind.toLowerCase()+'ing'} onSubmit={async v=>{await request('requests',{person:Number(v.person),kind});await changed('Request created');}}><Field name="person" label="Employee" options={eligible.map(p=>[p.id,p.name])}/></Form>:<Empty title="No eligible accounts"/>}</section>;
    })}</div>
    <section className="panel"><h2>Lifecycle requests</h2><div className="request-list">{data.requests.map(r=><div className="request-row" key={r.id}><div><strong>{r.name}</strong><span>{r.kind}</span></div>{r.finished?<Badge tone="green">Completed {when(r.finished)}</Badge>:<Form submit="Complete request" onSubmit={async()=>{await request('requests/'+r.id+'/finish',{});await changed('Request completed');}}/>}</div>)}</div>{!data.requests.length&&<Empty title="No lifecycle requests"/>}</section>
    <section className="panel"><h2>Password recovery queue</h2><p className="muted">Verify the employee's identity through your company process before issuing a recovery link. Deliver the link directly to that employee. It expires in 15 minutes.</p>{data.recovery.map(r=><div className="request-row" key={r.id}><div><strong>{r.name}</strong><span>{r.email} · {when(r.created)}</span></div><Form submit="Issue recovery link" onSubmit={async v=>{
      if(v.verified!=='on')throw new Error('Confirm identity verification.');
      const result=await request('recovery/'+r.id+'/issue',{});
      setLink(location.origin+'/#reset='+result.token);await changed('Recovery link issued');
    }}><label className="check"><input type="checkbox" required name="verified"/>Identity verified</label></Form></div>)}{!data.recovery.length&&<Empty title="No pending recovery requests"/>}</section>
    {link&&<Modal title="One-time recovery link" close={()=>setLink('')}><p>Share this link privately with the verified employee. Generating another link invalidates this one.</p><input aria-label="Recovery link" value={link} readOnly onFocus={e=>e.target.select()}/><button onClick={()=>setLink('')}>Done</button></Modal>}
    {create&&<Modal title="Create an employee account" close={()=>setCreate(false)}><Form submit="Create inactive account" onSubmit={async v=>{await request('people',{...v,force_password_change:v.force_password_change==='on'});setCreate(false);await changed('Account created');}}><Field name="name" label="Full name"/><Field name="email" label="Work email" type="email"/><div className="two-columns"><Field name="office" label="Branch"/><Field name="role" label="Role" options={['employee','agent','admin']}/></div><Field name="password" label="Temporary password" type="password" minLength={12} maxLength={128} autoComplete="new-password"/><label className="check"><input type="checkbox" name="force_password_change" defaultChecked/>Require password change at first sign-in</label><p className="muted">The new account stays inactive until its onboarding request is completed.</p></Form></Modal>}
    {edit&&<Modal title={'Edit '+edit.name} close={()=>setEdit(null)}><Form submit="Save profile" onSubmit={async v=>{await request('people/'+edit.id+'/profile',v);setEdit(null);await changed('Profile updated');}}><Field name="name" label="Name" defaultValue={edit.name}/><Field name="office" label="Branch" defaultValue={edit.office}/><Field name="role" label="Role" options={['employee','agent','admin']} defaultValue={edit.role}/><p className="muted">A role change revokes current sessions. Reassign active incidents before changing a support role.</p></Form></Modal>}
  </>;
}

const dayLabels=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const minutesToTime=value=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
const timeToMinutes=value=>Number(value.split(':')[0])*60+Number(value.split(':')[1]);
export function ServiceSettings({ data, changed }) {
  const c=data.calendar;
  return <><div className="page-title"><div><p className="eyebrow">SERVICE LEVEL MANAGEMENT</p><h1>Support hours and SLA</h1><p className="muted">Changes apply to new incidents. Existing incidents retain their calendar and deadlines.</p></div></div>
    <section className="panel"><Form submit="Save service targets" reset={false} onSubmit={async(v,form)=>{
      const calendar={name:v.name,timezone:v.timezone,start_minute:timeToMinutes(v.start),end_minute:timeToMinutes(v.end),weekdays:new FormData(form).getAll('day').map(Number),holidays:v.holidays.split(/[\s,]+/).filter(Boolean)};
      const policies=data.policies.map(p=>({priority:p.priority,response_minutes:Number(v[p.priority+'_response']),resolution_minutes:Number(v[p.priority+'_resolution'])}));
      await request('sla',{calendar,policies});await changed('Support calendar updated');
    }}><h2>Business calendar</h2><div className="two-columns"><Field name="name" label="Calendar name" defaultValue={c.name}/><Field name="timezone" label="IANA timezone" defaultValue={c.timezone} placeholder="Asia/Amman"/></div><fieldset><legend>Working days</legend><div className="day-grid">{dayLabels.map((day,i)=><label className="check" key={day}><input type="checkbox" name="day" value={i} defaultChecked={c.weekdays.includes(i)}/>{day}</label>)}</div></fieldset><div className="two-columns"><Field name="start" label="Opening time" type="time" min="06:00" max="22:00" defaultValue={minutesToTime(c.start_minute)}/><Field name="end" label="Closing time" type="time" min="06:00" max="22:00" defaultValue={minutesToTime(c.end_minute)}/></div><Field name="holidays" label="Holiday dates" type="textarea" optional placeholder="YYYY-MM-DD, one per line" defaultValue={c.holidays.join('\n')}/><h2>Priority targets in business minutes</h2><div className="table-scroll"><table><thead><tr><th>Priority</th><th>First response</th><th>Resolution</th></tr></thead><tbody>{data.policies.map(p=><tr key={p.priority}><td><Badge tone={p.priority==='P1'?'red':'blue'}>{p.priority}</Badge></td><td><input aria-label={p.priority+' response minutes'} name={p.priority+'_response'} type="number" required min="1" max="43200" defaultValue={p.response_minutes}/></td><td><input aria-label={p.priority+' resolution minutes'} name={p.priority+'_resolution'} type="number" required min="1" max="43200" defaultValue={p.resolution_minutes}/></td></tr>)}</tbody></table></div><Notice>In-app alerts are created within an hour of a target and when a target is missed. Checks run every minute while the service is awake and whenever a workspace opens. Waiting status keeps the SLA clock running.</Notice></Form></section>
  </>;
}

export function Reports({ overview=false, openTicket }) {
  const [range,setRange]=useState({from:'',to:''}),[result,setResult]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    const params=new URLSearchParams(Object.entries(range).filter(([,v])=>v));
    request('reports?'+params).then(r=>{if(active){setResult(r);setError('');}}).catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[range.from,range.to]);
  const fmt=(value,suffix='')=>value===null?'—':value+suffix;
  return <><div className="page-title"><div><p className="eyebrow">SERVICE INTELLIGENCE</p><h1>{overview?'Operations overview':'Performance reports'}</h1><p className="muted">Metrics use incidents opened in the selected period. Reporting dates use UTC.</p></div>{!overview&&<a className="button" href={'/api/reports/export?'+new URLSearchParams(Object.entries(range).filter(([,v])=>v))}>Export CSV</a>}</div>
    {!overview&&<section className="panel"><div className="filter-grid"><Field name="from" label="Opened from" type="date" optional value={range.from} onChange={e=>setRange(r=>({...r,from:e.target.value}))}/><Field name="to" label="Opened to" type="date" optional value={range.to} onChange={e=>setRange(r=>({...r,to:e.target.value}))}/></div></section>}
    {error&&<Notice error>{error}</Notice>}{!result&&!error&&<Notice>Loading service metrics…</Notice>}
    {result&&<><div className="metrics"><Metric title="Open incidents" value={result.open} note={result.total+' incidents in period'}/><Metric title="Resolution overdue" value={result.overdue} note="Open work past its target" tone={result.overdue?'risk':''}/><Metric title="Mean first response" value={fmt(result.responseMinutes,' min')} note={result.responded+' recorded responses'}/><Metric title="Resolution SLA met" value={fmt(result.resolutionAttainment,'%')} note={result.resolved+' resolved incidents'}/></div>
    <div className="cards"><section className="panel"><h2>Work by status</h2><Bars items={result.byState}/></section><section className="panel"><h2>Agent workload</h2><Bars items={result.workload}/>{!result.workload.length&&<Empty title="No open incidents"/>}</section><section className="panel"><h2>Priority distribution</h2><Bars items={result.byPriority}/></section><section className="panel"><h2>Incident categories</h2><Bars items={result.byCategory}/></section></div>
    {!overview&&<><div className="metrics"><Metric title="Mean resolution" value={fmt(result.resolutionMinutes,' min')} note="Business minutes where calendar exists"/><Metric title="Response SLA met" value={fmt(result.responseAttainment,'%')} note={result.responded+' measured responses'}/><Metric title="Response overdue" value={result.responseOverdue} note="Open incidents awaiting first response"/></div><div className="cards"><section className="panel"><h2>Recurring root causes</h2><Bars items={result.recurring}/>{!result.recurring.length&&<Empty title="No repeated causes"/>}</section><section className="panel"><h2>Incidents created by day</h2><Bars items={result.trends.map(t=>({label:t.day,count:t.created}))}/></section></div></>}
    {overview&&<section className="panel"><h2>Review the queue</h2><p>Open the incident workspace to assign work, investigate issues and follow service deadlines.</p><button onClick={openTicket}>Open incident workspace</button></section>}</>}
  </>;
}

export function Audit({ changed }) {
  const [filters,setFilters]=useState({search:'',entity:'',page:1}),[result,setResult]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    let active=true;const timer=setTimeout(()=>{
      request('audit?'+new URLSearchParams(filters)).then(r=>{if(active){setResult(r);setError('');}}).catch(e=>{if(active)setError(e.message);});
    },200);return()=>{active=false;clearTimeout(timer);};
  },[filters.search,filters.entity,filters.page]);
  return <><div className="page-title"><div><p className="eyebrow">GOVERNANCE AND RECOVERY</p><h1>Audit and backup</h1><p className="muted">Append-only events record operational changes and security actions.</p></div></div>
    <section className="panel"><div className="filter-grid"><Field label="Find audit events" name="search" optional value={filters.search} onChange={e=>setFilters(f=>({...f,search:e.target.value,page:1}))} placeholder="Actor, action or record ID"/><Field label="Entity" name="entity" value={filters.entity} onChange={e=>setFilters(f=>({...f,entity:e.target.value,page:1}))} options={['','incidents','accounts','assets','requests','comments','attachments','solutions','calendars','sla_policies','security'].map(x=>[x,x||'All entities'])}/></div>{error&&<Notice error>{error}</Notice>}{result&&<><div className="audit-list">{result.events.map(event=><details className="audit-event" key={event.id}><summary><Badge tone="blue">{event.action}</Badge><strong>{event.entity} #{event.record_id}</strong><span>{event.actor_name||'System'} · {when(event.at)}</span></summary><p className="muted">Request ID · {event.request_id||'Migration'}</p><div className="two-columns"><div><h3>Before</h3><pre>{JSON.stringify(event.before,null,2)}</pre></div><div><h3>After</h3><pre>{JSON.stringify(event.after,null,2)}</pre></div></div></details>)}</div><div className="pagination"><span>{result.total} events</span><div><button disabled={filters.page===1} onClick={()=>setFilters(f=>({...f,page:f.page-1}))}>Previous</button><span>{filters.page}</span><button disabled={filters.page*30>=result.total} onClick={()=>setFilters(f=>({...f,page:f.page+1}))}>Next</button></div></div></>}</section>
    <section className="panel"><h2>Encrypted database backup</h2><p>Download an encrypted application backup, including incident files and account password hashes. Keep the file and its passphrase separately. Restoring requires the passphrase and a separate empty PostgreSQL schema.</p><Form submit="Download encrypted backup" onSubmit={async v=>{if(v.passphrase!==v.confirm)throw new Error('Backup passphrases do not match.');const blob=await request('backups',{passphrase:v.passphrase});download(blob,'gulfops-'+new Date().toISOString().slice(0,10)+'.gops');await changed('Encrypted backup downloaded');}}><Field name="passphrase" label="Backup passphrase" type="password" minLength={16} maxLength={128} autoComplete="new-password"/><Field name="confirm" label="Confirm backup passphrase" type="password" minLength={16} maxLength={128} autoComplete="new-password"/></Form><p className="muted">A restore verification command is included in the repository. Sessions and recovery tokens are excluded from backups.</p></section>
  </>;
}
