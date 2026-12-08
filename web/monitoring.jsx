import React, { useEffect, useState } from 'react';
import { request, when } from './api';
import { Notice, Metric, Empty, Badge } from './ui';

const ms = n => n == null ? '—' : n + ' ms';
const mb = n => (n / 1048576).toFixed(1) + ' MiB';
export function Monitoring() {
  const [data,setData] = useState(null), [error,setError] = useState(''), [revision,setRevision] = useState(0);
  useEffect(()=>{
    let active = true, busy = false;
    async function load() {
      if (busy) return;
      busy = true;
      try { const value = await request('monitoring'); if(active){setData(value);setError('');} }
      catch(e){if(active)setError(e.message);}
      finally{busy=false;}
    }
    void load();
    const timer=setInterval(()=>{if(!document.hidden)void load();},30000);
    return()=>{active=false;clearInterval(timer);};
  },[revision]);
  return <>
    <div className="page-title"><div><p className="eyebrow">SYSTEM OBSERVABILITY</p><h1>System monitoring</h1><p className="muted">Per-instance operational metrics, reset on restart. Refreshes every 30 seconds while visible.</p></div><button onClick={()=>setRevision(v=>v+1)}>Refresh metrics</button></div>
    {error&&<Notice error>{error}</Notice>}
    {!data&&!error&&<Notice>Loading operational metrics…</Notice>}
    {data&&<>
      <div className="metrics">
        <Metric title="API requests" value={data.requests} note="Since process start"/>
        <Metric title="Server errors (5xx)" value={data.serverErrors} note="Since process start"/>
        <Metric title="Median latency" value={ms(data.recent.p50Ms)} note={data.recent.count+' recent requests'}/>
        <Metric title="P95 latency" value={ms(data.recent.p95Ms)} note="Recent requests, not an SLA"/>
        <Metric title="Process uptime" value={data.uptimeSeconds+' s'} note={'Started '+when(data.startedAt)}/>
        <Metric title="Process memory" value={mb(data.memory.rssBytes)} note={'Heap used '+mb(data.memory.heapUsedBytes)}/>
        <Metric title="Database pool" value={data.databasePool.total} note={data.databasePool.idle+' idle · '+data.databasePool.waiting+' waiting'}/>
      </div>
      <section className="panel"><h2>Background tasks</h2>{Object.entries(data.jobs).map(([name,job])=><article className="request-row" key={name}><div><strong>{name}</strong><span>Last run: {when(job.lastRun)} · Last success: {when(job.lastSuccess)} · Failures: {job.failures}</span></div><Badge tone={job.state==='ok'?'green':job.state==='failed'?'red':''}>{job.state}</Badge></article>)}</section>
      <section className="panel"><h2>Recent server errors</h2><p className="muted">Up to 20 errors. No request bodies, query strings, passwords or cookies are collected.</p>{data.errors.length?<div className="table-scroll"><table><thead><tr><th>Time</th><th>Route</th><th>Status</th><th>Request ID</th></tr></thead><tbody>{data.errors.map((event,i)=><tr key={i}><td>{when(event.timestamp)}</td><td>{event.method} {event.route}</td><td>{event.status}</td><td>{event.requestId}</td></tr>)}</tbody></table></div>:<Empty title="No server errors recorded"/>}</section>
    </>}
  </>;
}
