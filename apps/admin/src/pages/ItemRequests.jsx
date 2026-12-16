import { useState } from 'react';
import { Async, Badge, Button, Empty, Input, Modal, ReasonDialog, Segmented, Select, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { money, ago, fmtDateTime } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

/*
 * Pooja stores pick their items from the company list. When an item is missing they send it here;
 * it reaches customers only after the city team approves it (as a new item, or as an item that is already in the list).
 */
const STATUS = { requested: ['Waiting', 'gold'], approved: ['Approved', 'green'], rejected: ['Not added', 'red'] };

export default function ItemRequests({ onChange }) {
  useTitle('Item requests · pooja stores');
  const [tab, setTab] = useState('requested');
  const st = useData(() => api.get(`/admin/item-requests${tab ? `?status=${tab}` : ''}`), [tab], { pollMs: 30000 });
  const [approve, setApprove] = useState(null);
  const [reject, setReject] = useState(null);
  const [run] = useAction();
  const done = () => { st.reload(); onChange?.(); };
  return (
    <div className="stack">
      <div className="alert"><span>🪔</span><div>Pooja stores ask here for items that are not in the company list. Check the name, category and MRP, then approve:
        the item joins the list and goes live on that store&apos;s menu at the store&apos;s price. If it is really an item we already have,
        choose <b>Same as</b> and the store sells that one instead.</div>
      </div>
      <Segmented value={tab} onChange={setTab} options={[
        { value: 'requested', label: 'Waiting' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Not added' }, { value: '', label: 'All' },
      ]} />
      <Async state={st}>
        {({ requests, categories }) => (requests.length ? (
          <div className="req-grid">
            {requests.map((r) => (
              <div key={r.id} className="card req-card">
                <div className="req-top">
                  {r.photo_url ? <a href={r.photo_url} target="_blank" rel="noreferrer"><img className="req-photo" src={r.photo_url} alt="" /></a> : <div className="req-photo none">🪔</div>}
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row between" style={{ alignItems: 'flex-start' }}>
                      <div><b>{r.name}</b>{r.name_te && <div className="muted small">{r.name_te}</div>}</div>
                      <Badge tone={STATUS[r.status][1]} dot>{STATUS[r.status][0]}</Badge>
                    </div>
                    <div className="small mt-s">
                      <b>{money(r.price)}</b> <span className="muted">/ {r.unit_label} ({r.sell_unit}) · MRP {money(r.mrp)} · stock {r.stock_qty}</span>
                    </div>
                    <div className="small muted">{r.category_name || 'No category given'} · {r.shop_name} ({r.shop_code}) · <a href={`tel:${r.shop_phone}`}>{r.shop_phone}</a> · {ago(r.created_at)}</div>
                  </div>
                </div>
                {r.note && <div className="small" style={{ background: 'var(--fill)', borderRadius: 10, padding: '.5rem .7rem' }}>📝 {r.note}</div>}
                {r.similar?.length > 0 && (
                  <div className="small"><span className="muted">Already in the list:</span> {r.similar.map((s) => <span key={s.id} className="chip tiny" style={{ marginRight: 4 }}>{s.name} · {s.unit_label}{s.mrp ? ` · MRP ${money(s.mrp)}` : ''}</span>)}</div>
                )}
                {r.status === 'approved' && <div className="small muted">✓ Live as <b>{r.product_name || 'item'}</b> · {r.reviewed_by_name} · {fmtDateTime(r.reviewed_at)}</div>}
                {r.status === 'rejected' && <div className="small" style={{ color: 'var(--red-700)' }}>✕ {r.reason} <span className="muted">· {r.reviewed_by_name} · {fmtDateTime(r.reviewed_at)}</span></div>}
                {r.status === 'requested' && (
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    <Button size="sm" variant="danger secondary" onClick={() => setReject(r)}>Reject</Button>
                    <Button size="sm" onClick={() => setApprove({ r, categories })}>Approve…</Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : <Empty icon="🪔" title={tab === 'requested' ? 'No item requests waiting' : 'Nothing here'}>New requests from pooja stores show here.</Empty>)}
      </Async>
      <ApproveDialog x={approve} onClose={() => setApprove(null)} onDone={() => { setApprove(null); done(); }} />
      <ReasonDialog open={!!reject} title={`Reject “${reject?.name}”?`} confirmText="Reject request" onClose={() => setReject(null)}
        presets={['Already in the list — pick it from Add items', 'Not a pooja item', 'MRP looks wrong — please check and send again', 'Please send a clear photo']}
        onConfirm={(reason) => run(() => api.post(`/admin/item-requests/${reject.id}/reject`, { reason }), 'Request rejected — the store sees your reason').then(done)} />
    </div>
  );
}

function ApproveDialog({ x, onClose, onDone }) {
  const [f, setF] = useState(null);
  const [run, busy] = useAction();
  const r = x?.r;
  if (r && (!f || f.id !== r.id)) setF({ id: r.id, mode: 'new', name: r.name, name_te: r.name_te || '', category_id: r.category_id || '', mrp: r.mrp, product_id: r.similar?.[0]?.id || '' });
  if (!r || !f) return null;
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const same = f.mode === 'same';
  const body = same ? { product_id: Number(f.product_id) } : { name: f.name, name_te: f.name_te || null, category_id: f.category_id ? Number(f.category_id) : null, mrp: Number(f.mrp) };
  return (
    <Modal open title={`Approve “${r.name}”`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><div className="grow" />
        <Button loading={busy} disabled={same ? !f.product_id : !f.name || !f.category_id || !(Number(f.mrp) > 0)}
          onClick={() => run(() => api.post(`/admin/item-requests/${r.id}/approve`, body), same ? 'Done — the store now sells that item' : 'Approved — live on the store’s menu').then(onDone).catch(() => {})}>
          Approve</Button></>}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>{r.shop_name} sells it at <b>{money(r.price)}</b> / {r.unit_label}. The price must stay within the MRP.</p>
        {r.similar?.length > 0 && (
          <Segmented value={f.mode} onChange={(mode) => setF((v) => ({ ...v, mode }))} options={[{ value: 'new', label: 'Add as a new item' }, { value: 'same', label: 'Same as an item we have' }]} />
        )}
        {same ? (
          <Select label="It is really this item" value={f.product_id} onChange={set('product_id')}
            options={r.similar.map((s) => ({ value: s.id, label: `${s.name} · ${s.unit_label}${s.mrp ? ` · MRP ₹${Number(s.mrp)}` : ''}` }))} />
        ) : (
          <>
            <div className="form-grid">
              <Input label="Name customers see" required maxLength={80} value={f.name} onChange={set('name')} />
              <Input label="Telugu name" maxLength={80} value={f.name_te} onChange={set('name_te')} />
            </div>
            <div className="form-grid">
              <Select label="Category" value={f.category_id} onChange={set('category_id')} options={[{ value: '', label: 'Choose…' }, ...x.categories.map((c) => ({ value: c.id, label: `${c.icon || ''} ${c.name}` }))]} />
              <Input label="MRP (₹)" type="number" min="1" step="0.5" value={f.mrp} onChange={set('mrp')}
                error={Number(f.mrp) < Number(r.price) ? `The store sells it at ${money(r.price)} — MRP cannot be lower` : undefined} />
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
