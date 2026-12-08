import { Monitoring } from './monitoring';
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { request, when } from './api';
import { Form, Field, Notice, Empty, Badge } from './ui';
import { TicketList, TicketDetail } from './tickets';
import { Assets, Knowledge, People, Reports, ServiceSettings, Audit } from './administration';
import './style.css';

function Account({ user, signedOut }) {
  return <>
    <div className="page-title"><div><p className="eyebrow">YOUR PROFILE</p><h1>Account and security</h1></div></div>
    <div className="two-columns"><section className="panel"><h2>{user.name}</h2><dl><dt>Email</dt><dd>{user.email}</dd><dt>Branch</dt><dd>{user.office}</dd><dt>Role</dt><dd>{user.role}</dd></dl></section>
    <section className="panel"><h2>Change password</h2>{user.force_password_change&&<Notice>Your account uses a temporary password. Set a new password to open your workspace.</Notice>}
      <Form submit="Update password and sign out" onSubmit={async values=>{
        if(values.password!==values.confirm)throw new Error('The new passwords do not match.');
        await request('password',{current:values.current,password:values.password});signedOut('Password updated. Sign in with your new password.');
      }}><Field name="current" label="Current password" type="password" maxLength={128} autoComplete="current-password"/><Field name="password" label="New password" type="password" minLength={12} maxLength={128} autoComplete="new-password"/><Field name="confirm" label="Confirm new password" type="password" minLength={12} maxLength={128} autoComplete="new-password"/><p className="muted">Use at least 12 characters. Updating your password ends all current sessions.</p></Form>
    </section></div>
  </>;
}

function SignIn({ ready, message }) {
  const token=new URLSearchParams(location.hash.slice(1)).get('reset');
  const [screen,setScreen]=useState(token?'reset':'login'),[notice,setNotice]=useState(message||'');
  return <div className="auth-shell"><aside className="auth-story"><div className="brand"><span className="brand-symbol">G</span>GulfOps <strong>360</strong></div><div><p className="eyebrow">IT SERVICE OPERATIONS</p><h1>Keep every request moving.</h1><p>One workspace for support incidents, company equipment and the people who depend on them.</p></div><small>Internal service management</small></aside>
    <main className="auth-main"><div className="auth-card"><p className="eyebrow">GULFOPS 360</p><h1>{screen==='login'?'Welcome back':screen==='reset'?'Set a new password':'Recover account access'}</h1>
      {notice&&<Notice>{notice}</Notice>}
      {screen==='login'&&<><p className="muted">Sign in with your company account.</p><Form submit="Sign in" onSubmit={async values=>{await request('login',values);await ready();}}><Field name="email" label="Work email" type="email" autoComplete="username"/><Field name="password" label="Password" type="password" maxLength={128} autoComplete="current-password"/></Form><button className="text-button" onClick={()=>{setScreen('request');setNotice('');}}>Forgot your password?</button></>}
      {screen==='request'&&<><p className="muted">Request a recovery link from your administrator. They will verify your identity before providing access.</p><Form submit="Request recovery" onSubmit={async values=>{const result=await request('recovery/request',values);setNotice(result.message);}}><Field name="email" label="Work email" type="email" autoComplete="username"/></Form><button className="text-button" onClick={()=>{setScreen('login');setNotice('');}}>Back to sign in</button></>}
      {screen==='reset'&&<><p className="muted">Recovery links can be used once and expire after 15 minutes.</p><Form submit="Save new password" onSubmit={async values=>{
        if(values.password!==values.confirm)throw new Error('Passwords do not match.');
        await request('recovery/reset',{token,password:values.password});history.replaceState(null,'',location.pathname);setScreen('login');setNotice('Password recovered. Sign in with the new password.');
      }}><Field name="password" label="New password" type="password" minLength={12} maxLength={128} autoComplete="new-password"/><Field name="confirm" label="Confirm password" type="password" minLength={12} maxLength={128} autoComplete="new-password"/></Form></>}
    </div></main>
  </div>;
}

function Application() {
  const [data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [page,setPage]=useState('Tickets'),[ticket,setTicket]=useState(null),[revision,setRevision]=useState(0);
  const [toast,setToast]=useState(''),[authMessage,setAuthMessage]=useState(''),[showAlerts,setShowAlerts]=useState(false);
  const loadSequence=useRef(0);
  async function load() {
    const sequence=++loadSequence.current;
    try {
      const value=await request('desk?view=compact');
      if(sequence!==loadSequence.current)return null;
      setData(value);setError('');
      if(value.user.force_password_change)setPage('Account');
      return value;
    } catch(caught) {
      if(sequence!==loadSequence.current)return null;
      if(caught.status===401){signedOut();return null;}
      throw caught;
    }
  }
  async function initialLoad() {
    setLoading(true);setError('');
    try{await load();}catch(caught){setError(caught.message);}
    finally{setLoading(false);}
  }
  useEffect(()=>{void initialLoad();},[]);
  useEffect(()=>{
    if(!data || data.user.force_password_change)return;
    const timer=setInterval(()=>{if(!document.hidden)load().catch(()=>{});},60000);
    return()=>clearInterval(timer);
  },[data?.user.id,data?.user.force_password_change]);
  useEffect(()=>{
    if(!toast)return;
    const timer=setTimeout(()=>setToast(''),5000);return()=>clearTimeout(timer);
  },[toast]);
  function signedOut(message='') {
    loadSequence.current++;
    setData(null);setTicket(null);setShowAlerts(false);setAuthMessage(message);setPage('Tickets');
  }
  async function changed(message) {
    await load();setRevision(value=>value+1);setToast(message);
  }
  function navigate(next) {setPage(next);setTicket(null);setShowAlerts(false);}
  function openTicket(id){setPage('Tickets');setTicket(id);setShowAlerts(false);window.scrollTo({top:0,behavior:'instant'});}
  if(loading)return <main className="loading-screen"><div className="brand"><span className="brand-symbol">G</span>GulfOps 360</div><p role="status">Opening your workspace…</p></main>;
  if(error)return <main className="loading-screen"><Notice error>{error}</Notice><button onClick={initialLoad}>Try again</button></main>;
  if(!data)return <SignIn message={authMessage} ready={async()=>{
    const value=await load();setPage(value?.user.force_password_change?'Account':value?.user.role==='employee'?'Tickets':'Overview');setTicket(null);setAuthMessage('');
  }}/>;
  const user=data.user,staff=user.role!=='employee',admin=user.role==='admin';
  if(user.force_password_change)return <main className="forced-password"><Account user={user} signedOut={signedOut}/><button onClick={async()=>{await request('logout',{});signedOut();}}>Sign out</button></main>;
  const normalized={...data,people:data.people||[],notifications:data.notifications||[]};
  const unread=data.notifications.filter(n=>!n.read_at).length;
  const pages=[
    ...(staff?[['Overview','◫']]:[]),['Tickets','▤'],['Assets','▣'],['Knowledge','≡'],
    ...(admin?[['People','◎']]:[]),...(staff?[['Reports','▥']]:[]),
    ...(admin?[['SLA settings','◷'],['Audit & backup','▧'],['Monitoring','◉']]:[]),['Account','○'],
  ];
  return <div className="workspace"><aside className="sidebar"><a className="brand" href="/" aria-label="GulfOps 360 home"><span className="brand-symbol">G</span><span>GulfOps <strong>360</strong></span></a><nav aria-label="Workspace navigation">{pages.map(([label,icon])=><button key={label} aria-current={page===label?'page':undefined} onClick={()=>navigate(label)}><span aria-hidden="true">{icon}</span>{label}</button>)}</nav><div className="sidebar-profile"><div className="avatar">{user.name.slice(0,1)}</div><div><strong>{user.name}</strong><small>{user.role} · {user.office}</small></div></div></aside>
    <div className="main-shell"><header className="topbar"><span>{page}{ticket?' / INC-'+ticket:''}</span><div className="topbar-actions"><button aria-expanded={showAlerts} onClick={()=>setShowAlerts(v=>!v)} aria-label={'Notifications, '+unread+' unread'}>Notifications {unread>0&&<Badge tone="red">{unread}</Badge>}</button><button onClick={async()=>{try{await request('logout',{});signedOut();}catch(caught){setToast(caught.message);}}}>Sign out</button></div></header>
      {showAlerts&&<section className="notification-panel" aria-label="Service alerts"><h2>Service alerts</h2>{data.notifications.map(n=><article className={n.read_at?'read':''} key={n.id}><button className="text-button" onClick={async()=>{try{await request('notifications/'+n.id+'/read',{});await load();openTicket(n.incident);}catch(caught){setToast(caught.message);}}}>{n.message}</button><small className="block muted">{when(n.created)}{!n.read_at?' · Unread':''}</small></article>)}{!data.notifications.length&&<Empty title="No service alerts"/>}</section>}
      <main className="page-content">
        {page==='Overview'&&staff&&<Reports key={revision} overview openTicket={()=>navigate('Tickets')}/>}
        {page==='Tickets'&&(ticket?<TicketDetail key={ticket} id={ticket} user={user} data={normalized} back={()=>setTicket(null)} changed={changed}/>:<TicketList data={normalized} user={user} open={openTicket} changed={changed} revision={revision}/>)}
        {page==='Assets'&&<Assets data={normalized} user={user} changed={changed}/>}
        {page==='Knowledge'&&<Knowledge data={normalized} user={user} changed={changed}/>}
        {page==='People'&&admin&&<People data={normalized} user={user} changed={changed}/>}
        {page==='Reports'&&staff&&<Reports key={revision}/>}
        {page==='SLA settings'&&admin&&<ServiceSettings data={data} changed={changed}/>}
        {page==='Audit & backup'&&admin&&<Audit changed={changed}/>}
        {page==='Monitoring'&&admin&&<Monitoring/>}
        {page==='Account'&&<Account user={user} signedOut={signedOut}/>}
      </main>
    </div>{toast&&<div className="toast" role="status">{toast}</div>}
  </div>;
}
createRoot(document.getElementById('root')).render(<Application/>);
