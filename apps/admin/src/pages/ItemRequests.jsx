import { useState } from 'react';
import { Async, Badge, Button, Empty, Input, Modal, ReasonDialog, Segmented, Select, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { money, ago, fmtDateTime } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { usePhotoViewer } from '@phoolwala/shared/viewer.jsx';

/*
 * Pooja stores pick their items from the company list. When an item is missing they send it here;
 * it reaches customers only after the city team approves it. A shop's own items / prices / photos are live straight away
 * ("open by default"); the city team checks them on the first tab and can hide an item or remove a photo with a note.
 */
const STATUS = { requested: ['Waiting', 'gold'], approved: ['Approved', 'green'], rejected: ['Not added', 'red'] };

export default function ItemRequests({ onChange }) {
  useTitle('Shop items');
  const [view, setView] = useState('menu');
  return (
    <div className="stack">
      <Segmented value={view} onChange={setView} options={[{ value: 'menu', label: 'Shop items to check' }, { value: 'new', label: 'New item requests' }]} />
      {view === 'menu' ? <MenuApprovals onChange={onChange} /> : <NewItemRequests onChange={onChange} />}
    </div>
  );
}

/** New / changed shop items (own price + photo) — already live; the city team checks them and can hide one */
function MenuApprovals({ onChange }) {
  const st = useData(() => api.get('/admin/item-approvals'), [], { pollMs: 30000 });
  const [reject, setReject] = useState(null);   // { r, action: 'hide' | 'remove_photo' }
  const [viewer, view] = usePhotoViewer(api);
  const [run, busy] = useAction();
  const key = (r) => `${r.shop_id}-${r.product_id}`;
  const done = () => { st.reload(); onChange?.(); };
  const approve = (r) => run(() => api.post(`/admin/item-approvals/${r.shop_id}/${r.product_id}`, { action: 'approve' }), 'Marked as checked').then(done).catch(() => {});
  // ready reasons for "Hide item" / "Remove photo"; the admin can also write their own message
  const presetsFor = (x) => {
    const photo = ['Photo is not clear — please upload a clear photo of your own stock', 'Photo is not of this item', 'Flowers in the photo do not look fresh'];
    if (!x || x.action === 'remove_photo') return photo;
    const avg = x.r.city_avg_price ? money(Number(x.r.city_avg_price)) : null;
    return [
      avg ? `Price is too high — other shops here sell it at about ${avg}. Please correct it and save.` : 'Price is too high — please correct it and save.',
      avg ? `Price is too low — other shops here sell it at about ${avg}. Please check it and save.` : 'Price looks too low — please check it and save.',
      'Wrong item or wrong unit — please pick the right item from the list',
      'You do not sell this item — please remove it from your menu',
      ...photo,
    ];
  };
  return (
    <div className="stack">
      <div className="alert"><span>✅</span><div>Shops add items with <b>their own price and photo</b> and customers see them <b>straight away</b>.
        New items, new prices and new photos show here so you can check them: is the photo real and clear, is the price fair (compare with other shops in the city)?
        If something is wrong, <b>hide the item</b> or <b>remove the photo</b> with a note — the shop sees your note, fixes it and saves again.</div></div>
      <Async state={st}>
        {(rows) => (rows.length ? (
          <div className="req-grid">
            {rows.map((r) => {
              const newItem = !r.reviewed_at;
              const avg = r.city_avg_price ? Number(r.city_avg_price) : null;
              const far = avg && (Number(r.price) > avg * 1.5 || Number(r.price) < avg * 0.5);
              return (
                <div key={key(r)} className="card req-card">
                  <div className="req-top">
                    {r.photo_url ? <button type="button" className="req-photo-btn" onClick={() => view({ url: r.photo_url, label: `${r.name} — ${r.shop_name} · ${money(r.price)} / ${r.unit_label}` })} title="See the shop's photo"><img className="req-photo" src={r.photo_url} alt="" /></button>
                      : <div className="req-photo none" title="No shop photo — customers see the sample photo">{r.image_url ? <img className="req-photo" src={r.image_url} alt="" style={{ opacity: 0.45 }} /> : '📷'}</div>}
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row between" style={{ alignItems: 'flex-start' }}>
                        <div><b>{r.name}</b>{r.name_te && <div className="muted small">{r.name_te}</div>}</div>
                        <Badge tone="green" dot>{newItem ? 'Live · new' : 'Live · changed'}</Badge>
                      </div>
                      <div className="small mt-s"><b>{money(r.price)}</b> <span className="muted">/ {r.unit_label}{r.mrp ? ` · MRP ${money(r.mrp)}` : ''}</span></div>
                      <div className="small" style={far ? { color: 'var(--red-700)', fontWeight: 600 } : undefined}>
                        {avg ? `Other shops here: avg ${money(avg)} (${r.city_shops})` : 'No other shop in the city sells it yet'}{far ? ' — check this price' : ''}
                      </div>
                      <div className="small muted">{r.shop_name} ({r.shop_code}) · <a href={`tel:${r.shop_phone}`}>{r.shop_phone}</a> · {ago(r.submitted_at || r.updated_at)}{r.photo_url ? '' : ' · no photo'}</div>
                    </div>
                  </div>
                  <div className="row" style={{ justifyContent: 'flex-end', gap: '.4rem' }}>
                    {r.photo_url && <Button size="sm" variant="danger secondary" onClick={() => setReject({ r, action: 'remove_photo' })}>Remove photo</Button>}
                    <Button size="sm" variant="danger secondary" onClick={() => setReject({ r, action: 'hide' })}>Hide item</Button>
                    <Button size="sm" loading={busy} onClick={() => approve(r)}>Looks fine</Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : <Empty icon="✅" title="All checked">New shop items, prices and photos show here.</Empty>)}
      </Async>
      {viewer}
      <ReasonDialog open={!!reject} title={reject?.action === 'hide' ? `Hide “${reject?.r.name}” of ${reject?.r.shop_name} from customers?` : `Remove the photo of “${reject?.r.name}”? (the item stays on sale)`}
        confirmText={reject?.action === 'hide' ? 'Hide item' : 'Remove photo'} onClose={() => setReject(null)}
        presets={presetsFor(reject)} presetsAs="select" label="Message to the shop" placeholder="Pick a reason above, or write your own message to the shop"
        onConfirm={(note) => run(() => api.post(`/admin/item-approvals/${reject.r.shop_id}/${reject.r.product_id}`, { action: reject.action, note }), 'Done — the shop sees your note').then(() => { setReject(null); done(); })} />
    </div>
  );
}

function NewItemRequests({ onChange }) {
  const [tab, setTab] = useState('requested');
  const st = useData(() => api.get(`/admin/item-requests${tab ? `?status=${tab}` : ''}`), [tab], { pollMs: 30000 });
  const [approve, setApprove] = useState(null);
  const [reject, setReject] = useState(null);
  const [run] = useAction();
  const done = () => { st.reload(); onChange?.(); };
  return (
    <div className="stack">
      <div className="alert"><span>📝</span><div>Shops ask here for items that are not in the list. Check the name, category and price, then approve:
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
                  {r.photo_url ? <button type="button" className="req-photo-btn" onClick={() => view({ url: r.photo_url, label: r.name })} title="See the photo"><img className="req-photo" src={r.photo_url} alt="" /></button> : <div className="req-photo none">🪔</div>}
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row between" style={{ alignItems: 'flex-start' }}>
                      <div><b>{r.name}</b>{r.name_te && <div className="muted small">{r.name_te}</div>}</div>
                      <Badge tone={STATUS[r.status][1]} dot>{STATUS[r.status][0]}</Badge>
                    </div>
                    <div className="small mt-s">
                      <b>{money(r.price)}</b> <span className="muted">/ {r.unit_label} ({r.sell_unit}){r.mrp ? ` · MRP ${money(r.mrp)}` : ''} · {({ flowers: '🌸 flower shop', fruits: '🍎 fruit shop', pooja: '🪔 pooja store' })[r.shop_type] || ''}</span>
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
        ) : <Empty icon="📝" title={tab === 'requested' ? 'No item requests waiting' : 'Nothing here'}>New item requests from shops show here.</Empty>)}
      </Async>
      <ApproveDialog x={approve} onClose={() => setApprove(null)} onDone={() => { setApprove(null); done(); }} />
      <ReasonDialog open={!!reject} title={`Reject “${reject?.name}”?`} confirmText="Reject request" onClose={() => setReject(null)}
        presets={['Already in the list — pick it from Add items', 'Not something we sell', 'Price looks wrong — please check and send again', 'Please send a clear photo']}
        onConfirm={(reason) => run(() => api.post(`/admin/item-requests/${reject.id}/reject`, { reason }), 'Request rejected — the store sees your reason').then(done)} />
    </div>
  );
}

function ApproveDialog({ x, onClose, onDone }) {
  const [f, setF] = useState(null);
  const [run, busy] = useAction();
  const r = x?.r;
  if (r && (!f || f.id !== r.id)) setF({ id: r.id, mode: 'new', name: r.name, name_te: r.name_te || '', category_id: r.category_id || '', mrp: r.mrp || '', product_id: r.similar?.[0]?.id || '' });
  if (!r || !f) return null;
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const same = f.mode === 'same';
  const body = same ? { product_id: Number(f.product_id) } : { name: f.name, name_te: f.name_te || null, category_id: f.category_id ? Number(f.category_id) : null, mrp: f.mrp ? Number(f.mrp) : null };
  return (
    <Modal open title={`Approve “${r.name}”`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><div className="grow" />
        <Button loading={busy} disabled={same ? !f.product_id : !f.name || !f.category_id}
          onClick={() => run(() => api.post(`/admin/item-requests/${r.id}/approve`, body), same ? 'Done — the store now sells that item' : 'Approved — live on the store’s menu').then(onDone).catch(() => {})}>
          Approve</Button></>}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>{r.shop_name} sells it at <b>{money(r.price)}</b> / {r.unit_label}.</p>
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
              <Select label="Category" value={f.category_id} onChange={set('category_id')} options={[{ value: '', label: 'Choose…' }, ...x.categories.filter((c) => !c.department || c.department === r.shop_type).map((c) => ({ value: c.id, label: `${c.icon || ''} ${c.name}` }))]} />
              <Input label="MRP (₹, optional)" type="number" step="any" value={f.mrp} onChange={set('mrp')} />
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
