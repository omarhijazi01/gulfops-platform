import React, { useState, useRef, useEffect } from 'react';

export function Field({ label, name, type = 'text', options, optional = false, ...props }) {
  return <label className="field"><span>{label}</span>
    {options ? <select name={name} required={!optional} {...props}>{options.map(option => {
      const [value, title] = Array.isArray(option) ? option : [option, option];
      return <option key={value} value={value}>{title}</option>;
    })}</select> : type === 'textarea' ? <textarea name={name} required={!optional} rows={4} {...props}/> :
      <input type={type} name={name} required={!optional} {...props}/>}
  </label>;
}
export function Form({ children, onSubmit, submit = 'Save changes', reset = true, className = '', danger = false }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submitting = useRef(false);
  async function save(event) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    const form = event.currentTarget;
    setBusy(true); setError('');
    try {
      await onSubmit(Object.fromEntries(new FormData(form)), form);
      if (reset) form.reset();
    } catch (caught) {
      setError(caught.message + (caught.requestId ? ' · Reference ' + caught.requestId : ''));
    } finally { submitting.current = false; setBusy(false); }
  }
  return <form onSubmit={save} className={'form ' + className}>
    {children}<div className="form-actions"><button className={danger ? 'danger' : 'primary'} disabled={busy}>{busy ? 'Saving…' : submit}</button></div>
    {error && <p className="error" role="alert">{error}</p>}
  </form>;
}
export function Modal({ title, close, children }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  return <dialog ref={dialog} className="modal" onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2>{title}</h2><button className="icon-button" type="button" onClick={close} aria-label="Close dialog">×</button></header>
    {children}
  </dialog>;
}
export function Badge({ children, tone }) {
  return <span className={'badge ' + (tone || '')}>{children}</span>;
}
export function Empty({ title = 'Nothing here yet', children }) {
  return <div className="empty"><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}
export function Notice({ error, children }) {
  return <p className={error ? 'error' : 'notice'} role={error ? 'alert' : 'status'}>{children}</p>;
}
export function Metric({ title, value, note, tone }) {
  return <article className={'metric ' + (tone || '')}><span>{title}</span><strong>{value ?? '—'}</strong><small>{note}</small></article>;
}
export function Bars({ items, label = 'Distribution' }) {
  const max = Math.max(1, ...items.map(item => item.count));
  return <div className="bars" aria-label={label}>{items.map(item => <div className="bar-row" key={item.label}>
    <span>{item.label}</span><meter min="0" max={max} value={item.count}>{item.count}</meter><strong>{item.count}</strong>
  </div>)}</div>;
}
