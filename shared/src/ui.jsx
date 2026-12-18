import { Children, cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useState } from 'react';
import { Icon } from './icons.jsx';
import { ORDER_STATUS, ACCOUNT_STATUS, DISPATCH_STATUS, money, initials } from './format.js';
import { useT, tr } from './i18n.jsx';

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, tone = '') => {
    const id = Math.random();
    setItems((x) => [...x, { id, text, tone }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === 'error' ? 5000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>{t.tone === 'success' ? '✓' : t.tone === 'error' ? '!' : 'ℹ'} {t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
/** const toast = useToast(); toast('Saved', 'success') */
export const useToast = () => useContext(ToastCtx);

/** Wrap an async action: shows a spinner state, success / error toast. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn, success) => {
    setBusy(true);
    try {
      const r = await fn();
      if (success) toast(success, 'success');
      return r;
    } catch (e) {
      toast(e.message || tr('Something went wrong'), 'error');
      throw e;
    } finally {
      setBusy(false);
    }
  }, [toast]);
  return [run, busy];
}

// ---------------------------------------------------------------------------
// Basics
// ---------------------------------------------------------------------------
export function Button({ variant = '', size = '', block, loading, children, className = '', ...rest }) {
  const cls = ['btn', variant, size, block ? 'block' : '', className].filter(Boolean).join(' ');
  return (
    <button className={cls} disabled={loading || rest.disabled} {...rest}>
      {loading ? <span className="spinner sm" style={{ borderTopColor: 'currentColor' }} /> : null}
      {children}
    </button>
  );
}

/** Label + control + hint. The label is linked to the control (screen readers read it; tapping it focuses the field). */
export function Field({ label, hint, error, children, className = '' }) {
  const auto = useId();
  const only = Children.count(children) === 1 && isValidElement(children) ? children : null;
  const id = only?.props.id || auto;
  const noteId = error || hint ? `${id}-note` : undefined;
  const control = only ? cloneElement(only, { id, 'aria-describedby': noteId, 'aria-invalid': error ? true : undefined }) : children;
  return (
    <div className={`field ${className}`}>
      {label && <label htmlFor={only ? id : undefined}>{label}</label>}
      {control}
      {error ? <div className="err" id={noteId}>{error}</div> : hint ? <div className="hint" id={noteId}>{hint}</div> : null}
    </div>
  );
}

export function Input({ label, hint, error, className = '', ...rest }) {
  return (
    <Field label={label} hint={hint} error={error} className={className}>
      <input className={`input ${error ? 'invalid' : ''}`} {...rest} />
    </Field>
  );
}

export function Select({ label, hint, options = [], className = '', ...rest }) {
  return (
    <Field label={label} hint={hint} className={className}>
      <select className="input" {...rest}>
        {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
      </select>
    </Field>
  );
}

export function Textarea({ label, hint, className = '', ...rest }) {
  return <Field label={label} hint={hint} className={className}><textarea className="input" {...rest} /></Field>;
}

export function Switch({ checked, onChange, label, disabled }) {
  return (
    <label className="row" style={{ cursor: disabled ? 'not-allowed' : 'pointer' }}>
      <span className="switch"><input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span /></span>
      {label && <span className="strong small">{label}</span>}
    </label>
  );
}

export const Spinner = ({ small }) => <span className={`spinner ${small ? 'sm' : ''}`} />;
export const Loading = ({ text }) => <div className="loading"><div className="stack center"><Spinner />{text && <span className="muted small">{text}</span>}</div></div>;

export function Empty({ icon = '🌼', title, children, action }) {
  return (
    <div className="empty">
      <div className="icon">{icon}</div>
      {title && <h3>{title}</h3>}
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="alert error">
      <span>⚠️</span>
      <div className="grow">{error.message || String(error)}</div>
      {onRetry && <button className="btn sm secondary" onClick={onRetry}>{tr('Try again')}</button>}
    </div>
  );
}

/** Data gate: loading → error → children(data) */
export function Async({ state, children, loadingText }) {
  if (state.loading && state.data === undefined) return <Loading text={loadingText} />;
  if (state.error && state.data === undefined) return <ErrorBox error={state.error} onRetry={state.reload} />;
  return children(state.data);
}

export function Badge({ tone = '', children, dot, lg }) {
  return <span className={`badge ${tone} ${lg ? 'lg' : ''}`}>{dot && <span className="dot" />}{children}</span>;
}
export const OrderStatus = ({ status, lg }) => { const s = ORDER_STATUS[status] || { label: status, tone: '' }; return <Badge tone={s.tone} lg={lg} dot>{tr(s.label)}</Badge>; };
export const AccountStatus = ({ status }) => { const s = ACCOUNT_STATUS[status] || { label: status }; return <Badge tone={s.tone} dot>{tr(s.label)}</Badge>; };
export const DispatchStatus = ({ status }) => { const s = DISPATCH_STATUS[status]; return s && s.tone ? <Badge tone={s.tone}>{tr(s.label)}</Badge> : null; };

export function Avatar({ name, src, size = '', square }) {
  return <span className={`avatar ${size} ${square ? 'sq' : ''}`}>{src ? <img src={src} alt="" /> : initials(name)}</span>;
}

export function Stars({ value, count }) {
  if (!value) return <span className="rating new">New</span>;
  return <span className="rating" title={`${value} out of 5${count ? ` from ${count} ratings` : ''}`}>{Number(value).toFixed(1)} ★</span>;
}

export function StarInput({ value, onChange, size = 30 }) {
  return (
    <div className="row" role="radiogroup">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" aria-label={`${n} star`} onClick={() => onChange(n)}
          style={{ border: 0, background: 'none', fontSize: size, lineHeight: 1, color: n <= value ? '#eab308' : '#e5dccf', padding: 0 }}>★</button>
      ))}
    </div>
  );
}

export function Stat({ label, value, sub, icon, accent }) {
  return (
    <div className={`stat ${accent ? 'accent' : ''}`}>
      <div className="label">{icon && <Icon name={icon} size={15} />}{label}</div>
      <div className="value">{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

export function Segmented({ value, onChange, options }) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button type="button" key={o.value} role="tab" aria-selected={value === o.value} className={value === o.value ? 'active' : ''} onClick={() => onChange(o.value)}>
          {o.label}{o.count ? <span className="count">{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, title, onClose, children, footer, wide }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn icon sm ghost" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Ask for a reason, then run onConfirm(reason) */
export function ReasonDialog({ open, title, label = tr('Reason'), placeholder, confirmText = tr('Confirm'), danger = true, onClose, onConfirm, presets = [], presetsAs = 'chips' }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setReason(''); }, [open]);
  return (
    <Modal open={open} title={title} onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>{tr('Back')}</Button>
        <Button variant={danger ? 'danger' : ''} loading={busy} disabled={reason.trim().length < 3}
          onClick={async () => { setBusy(true); try { await onConfirm(reason.trim()); onClose(); } catch { /* toast shown */ } finally { setBusy(false); } }}>{confirmText}</Button>
      </>}>
      {presets.length > 0 && presetsAs === 'select' && (
        <Select label={tr('Choose a reason')} value={presets.includes(reason) ? reason : ''} onChange={(e) => setReason(e.target.value)}
          options={[{ value: '', label: tr('— pick one, or write your own below —') }, ...presets]} />
      )}
      {presets.length > 0 && presetsAs !== 'select' && (
        <div className="chips" style={{ flexWrap: 'wrap', marginBottom: '.8rem' }}>
          {presets.map((p) => <button key={p} type="button" className={`chip ${reason === p ? 'active' : ''}`} onClick={() => setReason(p)}>{p}</button>)}
        </div>
      )}
      <Textarea label={label} value={reason} placeholder={placeholder} onChange={(e) => setReason(e.target.value)} autoFocus />
    </Modal>
  );
}

export function Money({ v, exact }) { return <span className="num">{money(v, { exact })}</span>; }

export function QtyStepper({ value, onChange, min = 0, max = 99 }) {
  return (
    <div className="stepper" onClick={(e) => e.preventDefault()}>
      <button type="button" aria-label="Less" onClick={() => onChange(Math.max(min, value - 1))}><Icon name="minus" size={16} /></button>
      <span className="num">{value}</span>
      <button type="button" aria-label="More" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}><Icon name="plus" size={16} /></button>
    </div>
  );
}

/** Date range picker for reports */
export function DateRange({ from, to, onChange, presets = true }) {
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const back = (d) => new Date(Date.now() + 5.5 * 3600e3 - d * 86400e3).toISOString().slice(0, 10);
  const P = [{ k: 'Today', f: today, t: today }, { k: '7 days', f: back(6), t: today }, { k: '30 days', f: back(29), t: today }, { k: '90 days', f: back(89), t: today }];
  return (
    <div className="row wrap">
      {presets && <div className="segmented">{P.map((p) => <button key={p.k} className={from === p.f && to === p.t ? 'active' : ''} onClick={() => onChange(p.f, p.t)}>{tr(p.k)}</button>)}</div>}
      <input type="date" className="input" style={{ width: 'auto', minHeight: 40 }} value={from} max={to} onChange={(e) => onChange(e.target.value, to)} aria-label="From" />
      <span className="muted">to</span>
      <input type="date" className="input" style={{ width: 'auto', minHeight: 40 }} value={to} min={from} max={today} onChange={(e) => onChange(from, e.target.value)} aria-label="To" />
    </div>
  );
}

/** Simple sortable data table. columns: [{ key, label, render?, num?, sum? }] */
export function DataTable({ columns, rows, onRowClick, empty = tr('Nothing here yet'), footer, rowKey = 'id' }) {
  const [sort, setSort] = useState(null);
  let data = rows || [];
  if (sort) {
    const col = columns.find((c) => c.key === sort.key);
    const val = col.sortValue || ((r) => r[sort.key]);
    data = [...data].sort((a, b) => {
      const x = val(a), y = val(b);
      const nx = Number(x), ny = Number(y);
      const cmp = !Number.isNaN(nx) && !Number.isNaN(ny) && x !== null && y !== null && x !== '' ? nx - ny : String(x ?? '').localeCompare(String(y ?? ''));
      return sort.dir * cmp;
    });
  }
  if (!data.length) return <div className="card flat"><Empty icon="🗂️" title={empty} /></div>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={c.num ? 'num' : ''} style={{ cursor: c.noSort ? 'default' : 'pointer' }}
                onClick={() => !c.noSort && setSort((s) => ({ key: c.key, dir: s?.key === c.key ? -s.dir : -1 }))}>
                {c.label}{sort?.key === c.key ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((r, i) => (
            <tr key={r[rowKey] ?? i} className={onRowClick ? 'clickable' : ''} onClick={() => onRowClick?.(r)}>
              {columns.map((c) => <td key={c.key} className={c.num ? 'num' : ''}>{c.render ? c.render(r) : r[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
        {footer && <tfoot><tr>{columns.map((c, i) => <td key={c.key} className={c.num ? 'num' : ''}>{footer[c.key] ?? (i === 0 ? 'Total' : '')}</td>)}</tr></tfoot>}
      </table>
    </div>
  );
}

/** Export rows to a CSV file */
export function downloadCsv(filename, columns, rows) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [columns.map((c) => esc(c.label)).join(','), ...rows.map((r) => columns.map((c) => esc(c.csv ? c.csv(r) : r[c.key])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = filename;
  a.click();
}

/** File upload button */
export function UploadButton({ label = tr('Upload'), accept = 'image/*,application/pdf', onFile, busy, variant = 'secondary', size = 'sm' }) {
  return (
    <label className={`btn ${variant} ${size}`} style={{ cursor: 'pointer' }}>
      {busy ? <span className="spinner sm" /> : <Icon name="upload" size={16} />} {label}
      <input type="file" accept={accept} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
    </label>
  );
}

export function PageHead({ title, back, children }) {
  return (
    <div className="page-head">
      {back && <button className="back" onClick={back} aria-label="Back"><Icon name="back" /></button>}
      <h1 className="grow">{title}</h1>
      {children}
    </div>
  );
}

export function Steps({ items }) {
  return (
    <div className="steps">
      {items.map((s, i) => (
        <div key={i} className={`step ${s.state || ''}`}>
          <div className="dot">{s.state === 'done' ? '✓' : s.icon || i + 1}</div>
          <div><div className="t">{s.title}</div>{s.sub && <div className="s">{s.sub}</div>}</div>
        </div>
      ))}
    </div>
  );
}
