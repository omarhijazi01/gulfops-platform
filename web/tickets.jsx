import React, { useEffect, useState } from 'react';
import { request, when } from './api';
import { Field, Form, Modal, Badge, Empty, Notice } from './ui';

const categories = ['Access', 'Network', 'Software', 'Hardware'];
const states = ['New','Assigned','Investigating','Waiting','Escalated','Resolved','Closed'];
const priorities = ['P1','P2','P3','P4'];

export function TicketList({ data, user, open, revision, changed }) {
  const [filters, setFilters] = useState({ search: '', state: '', priority: '', category: '', owner: '', office: '', sla: '', page: 1 });
  const [result, setResult] = useState({ tickets: [], total: 0, page: 1, size: 20 });
  const [busy, setBusy] = useState(true), [error, setError] = useState(''), [create, setCreate] = useState(false);
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify(filters);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setBusy(true); setError('');
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams(Object.entries(filters).filter(([,value]) => value !== ''));
        const response = await request('tickets?' + params, undefined, { signal: controller.signal });
        if (active) setResult(response);
      } catch (caught) { if (active) setError(caught.message); }
      finally { if (active) setBusy(false); }
    }, 180);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [key, revision, retry]);
  function filter(name, value) { setFilters(current => ({ ...current, [name]: value, page: 1 })); }
  const staff = user.role !== 'employee';
  const people = data.people.filter(person => person.active && person.role !== 'employee');
  return <>
    <div className="page-title"><div><p className="eyebrow">SERVICE OPERATIONS</p><h1>{staff ? 'Incident workspace' : 'My support requests'}</h1><p className="muted">Track ownership, conversations and service targets.</p></div><button className="primary" onClick={() => setCreate(true)}>New incident</button></div>
    <section className="panel">
      <div className="filter-grid">
        <Field label="Search" name="search" optional placeholder="Reference, subject or description" value={filters.search} onChange={e => filter('search',e.target.value)}/>
        <Field label="Status" name="state" options={['',...states].map(value => [value,value || 'All statuses'])} value={filters.state} onChange={e => filter('state',e.target.value)}/>
        <Field label="Priority" name="priority" options={[['','All priorities'],...priorities]} value={filters.priority} onChange={e => filter('priority',e.target.value)}/>
        <Field label="Category" name="category" options={[['','All categories'],...categories]} value={filters.category} onChange={e => filter('category',e.target.value)}/>
        {staff && <Field label="Owner" name="owner" options={[['','All owners'],['none','Unassigned'],...people.map(p => [p.id,p.name])]} value={filters.owner} onChange={e => filter('owner',e.target.value)}/>}
        {staff && <Field label="Branch" name="office" options={[['','All branches'],...[...new Set(data.people.map(p => p.office))].filter(Boolean)]} value={filters.office} onChange={e => filter('office',e.target.value)}/>}
        <Field label="Service target" name="sla" options={[['','All targets'],['overdue','Resolution overdue'],['response','Response overdue']]} value={filters.sla} onChange={e => filter('sla',e.target.value)}/>
        <Field label="Opened from" name="from" type="date" optional value={filters.from || ''} onChange={e => filter('from',e.target.value)}/>
        <Field label="Opened to" name="to" type="date" optional value={filters.to || ''} onChange={e => filter('to',e.target.value)}/>
      </div>
      {busy && <Notice>Loading incidents…</Notice>}
      {error && <Notice error>{error} <button onClick={() => setRetry(value => value + 1)}>Retry</button></Notice>}
      {!error && <div className="table-scroll" aria-busy={busy}><table><thead><tr><th>Incident</th><th>Requester</th><th>Status</th><th>Owner</th><th>Response SLA</th><th>Resolution SLA</th></tr></thead>
        <tbody>{result.tickets.map(ticket => <tr key={ticket.id}>
          <td><button className="text-button ticket-name" onClick={() => open(ticket.id)}><small>INC-{ticket.id} · {ticket.category}</small><strong>{ticket.title}</strong></button><Badge tone={ticket.priority === 'P1' ? 'red' : 'blue'}>{ticket.priority}</Badge></td>
          <td>{ticket.requester_name}<small className="block muted">{ticket.office}</small></td>
          <td><Badge tone={['Resolved','Closed'].includes(ticket.state) ? 'green' : 'blue'}>{ticket.state}</Badge></td>
          <td>{ticket.owner_name || 'Unassigned'}</td>
          <td><Sla value={ticket.sla.response}/><small className="block muted">{when(ticket.response_due)}</small></td>
          <td><Sla value={ticket.sla.resolution}/><small className="block muted">{when(ticket.due)}</small></td>
        </tr>)}</tbody></table>{!result.tickets.length && !busy && <Empty title="No matching incidents">Adjust the filters or create a support request.</Empty>}</div>}
      <div className="pagination"><span>{result.total} incidents</span><div><button disabled={filters.page <= 1 || busy} onClick={() => setFilters(f => ({ ...f,page:f.page-1 }))}>Previous</button><span>Page {filters.page}</span><button disabled={filters.page * result.size >= result.total || busy} onClick={() => setFilters(f => ({ ...f,page:f.page+1 }))}>Next</button></div></div>
    </section>
    {create && <Modal title="Create a support request" close={() => setCreate(false)}><Form submit="Submit incident" onSubmit={async values => {
      const result = await request('tickets',values); setCreate(false); await changed('Incident created'); open(result.id);
    }}><Field name="title" label="Short summary" minLength={5} maxLength={160}/><Field name="details" label="What happened?" type="textarea" minLength={10} maxLength={3000}/><div className="two-columns"><Field name="category" label="Category" options={categories}/><Field name="priority" label="Priority" options={['P3','P1','P2','P4']}/></div><p className="muted">Response and resolution targets use the current support calendar. You can add files after submitting.</p></Form></Modal>}
  </>;
}

function Sla({ value }) {
  return <Badge tone={value === 'Breached' ? 'red' : value === 'At risk' ? 'amber' : 'green'}>{value}</Badge>;
}

export function TicketDetail({ id, user, data, back, changed }) {
  const [detail,setDetail] = useState(null), [error,setError] = useState(''), [revision,setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    request('tickets/' + id).then(result => { if(active){setDetail(result);setError('');} }).catch(e => {if(active)setError(e.message);});
    return () => {active=false;};
  }, [id,revision]);
  async function refresh(message) { setRevision(value => value+1); await changed(message); }
  if (error) return <><button onClick={back}>Back to queue</button><Notice error>{error}</Notice><button onClick={() => setRevision(v => v+1)}>Retry</button></>;
  if (!detail) return <Notice>Loading incident…</Notice>;
  const t = detail.ticket, staff = user.role !== 'employee';
  const active = !['Closed','Resolved'].includes(t.state);
  const canWork = staff && t.owner && (user.role === 'admin' || t.owner === user.id);
  const agents = data.people.filter(p => p.active && p.role !== 'employee');
  const work = action => async values => {
    try { await request('tickets/' + id + '/work',{...values,action,version:t.version}); await refresh('Incident updated'); }
    catch(e){setRevision(v=>v+1);throw e;}
  };
  return <>
    <button className="text-button" onClick={back}>Back to incident queue</button>
    <div className="page-title"><div><p className="eyebrow">INC-{id} · {t.category}</p><h1>{t.title}</h1></div><Badge tone={t.state === 'Closed' ? 'green':'blue'}>{t.state}</Badge></div>
    <div className="detail-grid"><div>
      <section className="panel"><h2>Issue description</h2><p className="pre">{t.details}</p><div className="facts"><span>Priority <strong>{t.priority}</strong></span><span>Requester <strong>{t.requester_name} · {t.office}</strong></span><span>Created <strong>{when(t.opened)}</strong></span><span>Handler <strong>{t.owner_name || 'Unassigned'}</strong></span></div>{t.cause && <Notice>Root cause · {t.cause}</Notice>}</section>
      <section className="panel"><h2>Conversation</h2>{!detail.comments.length && <Empty title="Start the conversation">Replies and support notes will appear here.</Empty>}{detail.comments.map(comment => <article className={'comment ' + (comment.private ? 'internal':'')} key={comment.id}><header><strong>{comment.name}</strong><small>{when(comment.created)}</small>{comment.private && <Badge tone="amber">Internal note</Badge>}</header><p className="pre">{comment.body}</p></article>)}
      {t.state !== 'Closed' && <Form submit="Post comment" onSubmit={async values => {
        await request('tickets/'+id+'/comments',{body:values.body,private:values.private==='on'});await refresh('Comment posted');
      }}><Field name="body" label="Message" type="textarea" minLength={2} maxLength={4000}/>{staff && <label className="check"><input type="checkbox" name="private"/>Internal support note</label>}</Form>}</section>
      <section className="panel"><h2>Attachments</h2><p className="muted">PNG, JPEG, PDF or UTF-8 text · up to 1 MB each · five files per incident. Files download for inspection.</p>{detail.attachments.map(file => <a className="file-link" key={file.id} href={'/api/attachments/'+file.id}>{file.filename}<small>{Math.ceil(file.size/1024)} KB · {file.name}</small></a>)}
      {t.state !== 'Closed' && <Form submit="Upload file" onSubmit={async values => {
        const file=values.file;
        if(!file?.size || file.size>1048576)throw new Error('Choose a file up to 1 MB.');
        const bytes=new Uint8Array(await file.arrayBuffer());
        let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);
        await request('tickets/'+id+'/attachments',{filename:file.name,mime:file.type||'text/plain',content:btoa(binary)});
        await refresh('Attachment uploaded');
      }}><Field name="file" label="Choose a file" type="file" accept=".png,.jpg,.jpeg,.pdf,.txt"/></Form>}</section>
      <section className="panel"><h2>Activity timeline</h2><ol className="timeline">{detail.events.map(event => <li key={event.id}><strong>{event.action}</strong><span>{event.name} · {when(event.at)}</span>{event.note && <p>{event.note}</p>}</li>)}</ol></section>
    </div><aside>
      <section className="panel"><h2>Service targets</h2><h3>First response</h3><Sla value={t.sla.response}/><p>{when(t.response_due)}</p><h3>Resolution</h3><Sla value={t.sla.resolution}/><p>{when(t.due)}</p><small className="muted">{t.calendar_snapshot ? t.calendar_snapshot.name+' · '+t.calendar_snapshot.timezone : 'Legacy elapsed-time target'}. Waiting for a requester keeps the service clock running.</small></section>
      {staff && active && <section className="panel"><h2>Route incident</h2><Form submit="Assign owner" onSubmit={work('Assign')} reset={false}><Field name="owner" label="Support owner" options={agents.map(p=>[p.id,p.name])} defaultValue={t.owner||agents[0]?.id}/></Form><details><summary>Escalate to another owner</summary><Form submit="Escalate" onSubmit={work('Escalate')}><Field name="owner" label="Escalation owner" options={agents.filter(p=>p.id!==t.owner).map(p=>[p.id,p.name])}/><Field name="note" label="Reason for escalation" minLength={5} maxLength={1500}/></Form></details></section>}
      {canWork && t.state!=='Closed' && <section className="panel"><h2>Work actions</h2>{['Assigned','Escalated','Waiting'].includes(t.state) && <Form submit="Start investigation" onSubmit={work('Investigate')}/>}
        {['Investigating','Escalated'].includes(t.state) && <details><summary>Wait for requester</summary><Form submit="Set waiting" onSubmit={work('Wait')}><Field name="note" label="Information needed" minLength={5}/></Form></details>}
        {['Investigating','Escalated','Waiting'].includes(t.state) && <Form submit="Resolve incident" onSubmit={work('Resolve')}><Field name="cause" label="Root cause" minLength={3}/><Field name="note" label="Resolution" type="textarea" minLength={5} maxLength={1500}/></Form>}
        {t.state==='Resolved' && <><Form submit="Close incident" onSubmit={work('Close')}/><details><summary>Reopen incident</summary><Form submit="Reopen" onSubmit={work('Reopen')}><Field name="note" label="Reason" minLength={5}/></Form></details></>}
      </section>}
    </aside></div>
  </>;
}
