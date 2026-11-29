import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
async function api(path,body){
 const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 if(!r.ok){const e=await r.json();throw Object.assign(Error(e.error),{status:r.status});}
 return r.headers.get('content-type')?.includes('json')?r.json():{};
}
function Form({title,fields,save}){
 const [error,setError]=useState(''),[busy,B]=useState(false);
 async function submit(e){e.preventDefault();const f=e.currentTarget;B(true);setError('');
 try{await save(Object.fromEntries(new FormData(f)));f.reset();}catch(x){setError(x.message);}finally{B(false);}}
 return <form onSubmit={submit}>{fields.map(([name,label,options])=><label key={name}>{label}{Array.isArray(options)?<select name={name} required>{options.map(item=>{const [v,l]=Array.isArray(item)?item:[item,item];return <option key={v} value={v}>{l}</option>;})}</select>:options==='area'?<textarea name={name} required/>:<input name={name} type={options||'text'} required/>}</label>)}<button disabled={busy}>{busy?'Saving…':title}</button>{error&&<strong role="alert">{error}</strong>}</form>;
}
function Desk(){
 const [data,D]=useState(null),[tab,T]=useState('Incidents'),[id,I]=useState(0),[search,S]=useState(''),[msg,M]=useState('');
 const [initializing,setInitializing]=useState(true),[startupError,setStartupError]=useState('');
 async function refresh(){try{D(await api('desk'));}catch(e){if(e.status===401){D(null);return;}throw e;}}
 async function restoreSession(){
  setInitializing(true);setStartupError('');
  try{await refresh();}catch(e){setStartupError(e.message);}
  finally{setInitializing(false);}
 }
 useEffect(()=>{void restoreSession();},[]);
 const submit=(url,extra={})=>async values=>{await api(url,{...values,...extra});await refresh();M('Saved');};
 if(initializing)return <main className="login"><header>GulfOps 360</header><p role="status">Opening your workspace…</p></main>;
 if(startupError)return <main className="login"><header>GulfOps 360</header><p role="alert">{startupError}</p><button onClick={restoreSession}>Try again</button></main>;
 if(!data)return <main className="login"><header>GulfOps 360</header><h1>Service desk sign in</h1><Form title="Sign in" fields={[[ 'email','Work email','email'],['password','Password','password']]} save={async v=>{await api('login',v);await refresh();T('Incidents');I(0);M('');}}/><p>{msg}</p></main>;
 const {user,tickets,people,assets,requests,solutions,stats,history,recurring}=data;
 const staff=user.role!=='employee',admin=user.role==='admin',t=tickets.find(x=>x.id===id);
 const agents=people.filter(x=>x.active&&x.role!=='employee').map(x=>[x.id,x.name]);
 const work=action=>submit('tickets/'+id+'/work',{action});
 const active=t&&!['Closed','Resolved'].includes(t.state);
 return <main><header><b>GulfOps 360</b><span>{user.name} · {user.office} · {user.role}</span><button onClick={async()=>{try{await api('logout',{});D(null);M('');}catch(e){M(e.message);}}}>Sign out</button></header><nav>{['Incidents','Assets','Knowledge',...(staff?['Performance']:[]),...(admin?['People']:[])].map(x=><button aria-current={x===tab?'page':undefined} key={x} onClick={()=>{T(x);I(0);M('');S('');}}>{x}</button>)}</nav><p role="status">{msg}</p><h1>{tab}</h1>
 {tab==='Incidents'&&!t&&<><details><summary>New incident</summary><Form title="Submit incident" fields={[['title','Summary'],['details','What happened?','area'],['category','Category',['Access','Network','Software','Hardware']],['priority','Priority',['P3','P1','P2','P4']]]} save={submit('tickets')}/></details><input placeholder="Filter incidents" aria-label="Filter incidents" value={search} onChange={e=>S(e.target.value)}/>{tickets.filter(x=>(x.title+' '+x.state+' '+x.id).toLowerCase().includes(search.toLowerCase())).map(x=><button className="row" key={x.id} onClick={()=>I(x.id)}><small>INC-{x.id} · {x.priority}</small><b>{x.title}</b><span>{x.state} · {x.owner_name||'Unassigned'}</span></button>)}</>}
 {tab==='Incidents'&&t&&<><button onClick={()=>I(0)}>Back to queue</button><article><small>INC-{id} · {t.category} · {t.priority}</small><h2>{t.title}</h2><p>{t.details}</p><p>{t.requester_name} · {t.office} · {t.state} · {t.owner_name||'Unassigned'}</p><p>Resolution due {new Date(t.due).toLocaleString()}</p>{t.cause&&<p>Root cause · {t.cause}</p>}</article>
 {staff&&active&&<details><summary>Route incident</summary><Form title="Assign" fields={[[ 'owner','Support owner',agents]]} save={work('Assign')}/><Form title="Escalate" fields={[[ 'owner','New escalation owner',agents.filter(([owner])=>owner!==t.owner)],['note','Escalation reason']]} save={work('Escalate')}/></details>}
 {staff&&t.owner&&(admin||t.owner===user.id)&&<>{active&&<Form title="Send response" fields={[[ 'note','Public response','area']]} save={work('Reply')}/>}
 {['Assigned','Escalated'].includes(t.state)&&<Form title="Start investigation" fields={[]} save={work('Investigate')}/>}
 {['Escalated','Investigating'].includes(t.state)&&<Form title="Resolve" fields={[[ 'cause','Root cause'],['note','Resolution']]} save={work('Resolve')}/>}
 {t.state==='Resolved'&&<Form title="Close incident" fields={[]} save={work('Close')}/>}</>}
 <h2>Activity</h2>{history.filter(h=>h.incident===id).map(h=><article key={h.id}><small>{new Date(h.at).toLocaleString()} · {h.name}</small><p>{h.action} · {h.note}</p></article>)}</>}
 {tab==='Assets'&&<>{admin&&<Form title="Register device" fields={[[ 'tag','Asset tag'],['model','Model']]} save={submit('assets')}/>}
 {assets.map(a=><article key={a.id}><h2>{a.tag} · {a.model}</h2><p>{a.name||'In stock'}</p>{admin&&<Form title="Update custody" fields={[[ 'person','Assign to',[['stock','Return to stock'],...people.filter(p=>p.active).map(p=>[p.id,p.name])]]]} save={v=>submit('assets/'+a.id+'/custody')({person:v.person==='stock'?null:v.person})}/>}</article>)}{!assets.length&&<p>No assigned devices.</p>}</>}
 {tab==='Knowledge'&&<>{staff&&<details><summary>Add solution</summary><Form title="Publish solution" fields={[[ 'title','Title'],['body','Solution','area']]} save={submit('solutions')}/></details>}<input placeholder="Find a solution" aria-label="Find a solution" value={search} onChange={e=>S(e.target.value)}/>{solutions.filter(s=>(s.title+s.body).toLowerCase().includes(search.toLowerCase())).map((s,i)=><article key={i}><h2>{s.title}</h2><p>{s.body}</p></article>)}</>}
 {tab==='Performance'&&stats&&<><article><h2>Overdue incidents</h2><big>{stats.overdue}</big></article><article><h2>Mean time to first response</h2><big>{stats.minutes===null?'Awaiting first response':stats.minutes+' min'}</big><p>{stats.replies} incidents with a recorded reply · all time</p></article><article><h2>Repeating root causes</h2>{recurring.map(x=><p key={x.cause}>{x.cause} · {x.total}</p>)}{!recurring.length&&<p>No cause recorded twice yet.</p>}</article></>}
 {tab==='People'&&admin&&<><details><summary>Create an account</summary><Form title="Create inactive account" fields={[[ 'name','Name'],['email','Email','email'],['office','Branch'],['role','Role',['employee','agent','admin']],['password','Initial password (12+ characters)','password']]} save={submit('people')}/></details>{['Onboard','Offboard'].map(kind=>{const eligible=people.filter(p=>p.active===(kind==='Offboard')&&p.id!==user.id);return eligible.length>0&&<Form key={kind} title={'Request '+kind.toLowerCase()+'ing'} fields={[[ 'person','Employee',eligible.map(p=>[p.id,p.name])]]} save={submit('requests',{kind})}/>;})}
 {requests.map(r=><article key={r.id}><b>{r.name} · {r.kind}</b>{r.finished?<p>Completed</p>:<Form title="Complete request" fields={[]} save={submit('requests/'+r.id+'/finish')}/>}</article>)}{people.map(p=><p key={p.id}>{p.name} · {p.role} · {p.active?'Active':'Inactive'}</p>)}</>}
 </main>;
}
createRoot(document.getElementById('root')).render(<Desk/>);
