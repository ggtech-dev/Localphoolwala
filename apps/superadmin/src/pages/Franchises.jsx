import { useState } from 'react';
import { Async, Badge, Button, DataTable, Input, Modal, ReasonDialog, Select, useAction, Loading } from '@phoolwala/shared/ui.jsx';
import { UpiTestQr } from '@phoolwala/shared/upi.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { LocationPicker } from '@phoolwala/shared/map.jsx';
import { money, fmtDateTime, km, moneySplit, DELIVERY_FEE_TO, deliveryFeeFor, feeRange, slabRows } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { usePhotoViewer } from '@phoolwala/shared/viewer.jsx';

const BLANK = {
  code: '', name: '', district: '', state: 'Telangana', center_lat: 18.1018, center_lng: 78.852,
  service_radius_km: 15, shop_radius_km: 8, agent_radius_km: 6,
  delivery_fee: 50, agent_payout: 0, commission_pct: 6, franchise_share_pct: 50, min_order_amount: 99,
  delivery_fee_to: 'franchise', upi_id: '', upi_name: '', delivery_fee_slabs: [],
  owner_name: '', owner_phone: '', agreement_start: '', status: 'active',
};
const FIELD = { delivery_fee: 'Flat delivery fee', agent_payout: 'Partner pay', commission_pct: 'Commission %', franchise_share_pct: 'City share %', min_order_amount: 'Minimum order', delivery_fee_slabs: 'Delivery charge by order size', delivery_fee_to: 'Delivery charge goes to' };
// Suggested for small towns: cheap delivery for small pooja orders, gentle steps, capped for big orders
const SUGGESTED_SLABS = [{ up_to: 250, fee: 29 }, { up_to: 500, fee: 39 }, { up_to: 1000, fee: 59 }, { up_to: null, fee: 69 }];

export default function Franchises({ onChange }) {
  useTitle('Cities & fees');
  const st = useData(() => api.get('/super/franchises'), []);
  const [edit, setEdit] = useState(null); // 'new' | id
  return (
    <div className="stack">
      <div className="row between wrap">
        <p className="muted" style={{ margin: 0 }}>Each city is a franchise with its own admin, fees and service area. Fee changes apply to new orders only.</p>
        <Button onClick={() => setEdit('new')}>+ New city</Button>
      </div>
      {st.data?.some((f) => f.upi_request) && <UpiRequests rows={st.data.filter((f) => f.upi_request)} onDone={() => { st.reload(); onChange?.(); }} />}
      <Async state={st}>
        {(rows) => (
          <div className="grid-3">
            {rows.map((f) => (
              <button key={f.id} className="card stack" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => setEdit(f.id)}>
                <div className="row between"><div><h3 style={{ margin: 0 }}>{f.name}</h3><div className="tiny muted">{f.code} · {f.district} district</div></div><Badge tone={f.status === 'active' ? 'green' : 'gold'}>{f.status}</Badge></div>
                <div className="row between">
                  <div><div className="tiny muted strong">DELIVERY FEE{f.delivery_fee_slabs?.length ? ' (BY ORDER SIZE)' : ''}</div><div className="fee-big">{feeRange(f.delivery_fee_slabs, f.delivery_fee)}</div></div>
                  <div className="kv small" style={{ textAlign: 'right' }}>
                    <dt>Delivery charge to</dt><dd>{f.delivery_fee_to === 'franchise' ? 'City' : 'Shared'}</dd>
                    <dt>Partner pay</dt><dd>{money(f.agent_payout)}</dd>
                    <dt>Commission</dt><dd>{Number(f.commission_pct)}%{Number(f.commission_pct) === 0 ? ' (launch)' : ''}</dd>
                    <dt>{f.delivery_fee_to === 'franchise' ? 'City share of commission' : 'City share'}</dt><dd>{Number(f.franchise_share_pct)}%</dd>
                  </div>
                </div>
                <div className="tiny muted">UPI: {f.upi_id ? <span className="strong">{f.upi_id}</span> : <span style={{ color: 'var(--red-700)' }}>not set</span>}{f.upi_qr_url ? ' · scanner ✓' : ''}{f.upi_request ? <span style={{ color: 'var(--gold-700, #a16207)' }}> · change waiting</span> : null}</div>
                <div className="small muted">{f.shops_approved} shops · {f.agents_approved} partners · {f.admins} admins · last 30 days {money(f.gross_sales)} sales</div>
              </button>
            ))}
            {!rows.length && <div className="card muted">No cities yet. Create the first one.</div>}
          </div>
        )}
      </Async>
      {edit && <Editor id={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { st.reload(); onChange?.(); }} />}
    </div>
  );
}

/** City managers ask to set / change the city UPI; riders show it only after head office approves */
function UpiRequests({ rows, onDone }) {
  const [run, busy] = useAction();
  const [reject, setReject] = useState(null);
  const [viewer, view] = usePhotoViewer(api);
  const review = (id, body) => api.post(`/super/upi-requests/${id}/review`, body);
  return (
    <div className="card stack" style={{ borderColor: 'var(--gold-100, #fde68a)' }}>
      <div className="card-head"><h3>UPI change requests ({rows.length})</h3></div>
      <p className="small muted" style={{ margin: 0 }}>Customer money goes to this account. Check the UPI ID and the account name, scan the test QR (it opens ₹1, no need to pay),
        and check the scanner photo shows the <b>same</b> account. Riders see it as soon as you approve.</p>
      {rows.map((f) => {
        const u = f.upi_request;
        return (
          <div key={u.id} className="card flat row wrap" style={{ gap: '1.25rem', alignItems: 'flex-start' }}>
            <div className="stack grow" style={{ gap: '.25rem', minWidth: 220 }}>
              <b>{f.name} ({f.code})</b>
              <div className="small">Now: {f.upi_id ? <><b>{f.upi_id}</b> · {f.upi_name}</> : <span className="muted">not set</span>}</div>
              <div className="small">Asked: <b>{u.upi_id}</b> · {u.upi_name}</div>
              {u.note && <div className="small" style={{ background: 'var(--fill)', borderRadius: 10, padding: '.4rem .6rem' }}>📝 {u.note}</div>}
              <div className="tiny muted">{u.requested_by_name || 'City manager'} · {fmtDateTime(u.requested_at)}</div>
              <div className="row" style={{ gap: '.4rem', marginTop: '.4rem' }}>
                <Button size="sm" variant="danger secondary" onClick={() => setReject(u)}>Say no</Button>
                <Button size="sm" loading={busy} onClick={() => run(() => review(u.id, { action: 'approve' }), `Approved — ${f.name} riders now show ${u.upi_id}`).then(onDone).catch(() => {})}>Approve</Button>
              </div>
            </div>
            <div className="stack" style={{ gap: '.25rem', alignItems: 'center' }}><div className="tiny muted strong">TEST QR (₹1)</div><UpiTestQr upiId={u.upi_id} name={u.upi_name} size={130} /></div>
            <div className="stack" style={{ gap: '.25rem', alignItems: 'center' }}><div className="tiny muted strong">SCANNER PHOTO</div>
              {u.qr_url ? <a href={u.qr_url} onClick={(e) => { e.preventDefault(); view({ url: u.qr_url, label: `${f.name} — scanner photo for ${u.upi_id}` }); }}><img src={u.qr_url} alt="Scanner photo" style={{ width: 130, height: 130, objectFit: 'contain', borderRadius: 10, border: '1px solid var(--line)' }} /></a> : <span className="small muted">none sent</span>}</div>
          </div>
        );
      })}
      {viewer}
      <ReasonDialog open={!!reject} title={`Say no to ${reject?.upi_id}?`} confirmText="Say no" onClose={() => setReject(null)}
        presets={['UPI ID does not open the right account name', 'Scanner photo is a different account from the UPI ID', 'Scanner photo is not clear — send a clear photo', 'Please use the franchise business account, not a personal one']}
        label="Message to the city manager" onConfirm={(reason) => run(() => review(reject.id, { action: 'reject', reason }), 'Sent back to the city manager').then(() => { setReject(null); onDone(); })} />
    </div>
  );
}

function Editor({ id, onClose, onSaved }) {
  const st = useData(() => (id ? api.get(`/super/franchises/${id}`) : Promise.resolve(null)), [id]);
  if (id && !st.data) return <Modal open title="City" onClose={onClose}><Loading /></Modal>;
  return <EditorForm initial={st.data} onClose={onClose} onSaved={() => { st.reload(); onSaved(); }} />;
}

function EditorForm({ initial, onClose, onSaved }) {
  const [f, setF] = useState(() => (initial ? Object.fromEntries(Object.keys(BLANK).map((k) => [k, initial[k] ?? ''])) : BLANK));
  const [run, busy] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const num = (k, label, hint, step = '1') => <Input label={label} hint={hint} type="number" step={step} min="0" required value={f[k]} onChange={set(k)} />;
  const cityMode = f.delivery_fee_to === 'franchise';
  const slabs = Array.isArray(f.delivery_fee_slabs) ? f.delivery_fee_slabs : [];
  const ex = (items) => moneySplit(items, deliveryFeeFor(items, slabs, f.delivery_fee), f.agent_payout, f.commission_pct, f.franchise_share_pct, f.delivery_fee_to);
  const examples = [100, 500, 1200].map((items) => [items, ex(items)]);
  const e500 = examples[1][1];
  const commCity = cityMode ? (Number(f.commission_pct) * Number(f.franchise_share_pct)) / 100 : null;
  const save = () => run(async () => {
    const body = { ...f, agreement_start: f.agreement_start ? String(f.agreement_start).slice(0, 10) : '' };
    if (initial) await api.put(`/super/franchises/${initial.id}`, body); else await api.post('/super/franchises', body);
    onSaved(); onClose();
  }, initial ? 'City saved — new orders use these numbers' : 'City created');
  return (
    <Modal open wide title={initial ? `${initial.name} (${initial.code})` : 'New city'} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button loading={busy} onClick={save}>{initial ? 'Save changes' : 'Create city'}</Button></>}>
      <div className="stack" style={{ gap: '1.1rem' }}>
        <div className="section-box stack">
          <h3 style={{ margin: 0 }}>Money rules</h3>
          <Select label="Delivery charge goes to" value={f.delivery_fee_to} onChange={(e) => setF({ ...f, delivery_fee_to: e.target.value, ...(e.target.value === 'franchise' ? { agent_payout: 0 } : {}) })}
            options={Object.entries(DELIVERY_FEE_TO).map(([value, label]) => ({ value, label }))} />
          <div className="form-grid">
            {num('delivery_fee', slabs.length ? 'Flat delivery fee (₹)' : 'Delivery fee (₹, customer pays)', slabs.length ? 'Not used while order-size slabs are set below' : 'Same for every order', '0.01')}
            {num('agent_payout', 'Partner pay (₹ per delivery)', cityMode ? 'Salaried riders: keep 0. Any amount here is paid from the city’s delivery charge.' : 'Paid to the freelance partner', '0.01')}
            {num('commission_pct', 'Commission on flowers (%)', '0 = launch offer, shops keep 100%', '0.01')}
            {num('franchise_share_pct', cityMode ? 'City share of the commission (%)' : 'City share of platform income (%)', cityMode ? 'e.g. 50 → 6% commission = 3% city + 3% head office' : 'The rest goes to head office', '0.01')}
            {num('min_order_amount', 'Minimum order (₹, flowers only)', undefined, '0.01')}
          </div>
          <SlabEditor slabs={slabs} onChange={(v) => setF((x) => ({ ...x, delivery_fee_slabs: v }))} />
          <div className={`alert ${e500.city < 0 || e500.platform < 0 ? 'warn' : ''}`}>
            <div className="stack" style={{ gap: ".3rem" }}>
            {Number(f.commission_pct) > 0 && <div style={{ marginBottom: ".35rem" }}>Commission split: <b>city {+(cityMode ? commCity : (Number(f.commission_pct) * Number(f.franchise_share_pct)) / 100).toFixed(2)}%</b> + <b>head office {+(Number(f.commission_pct) - (cityMode ? commCity : (Number(f.commission_pct) * Number(f.franchise_share_pct)) / 100)).toFixed(2)}%</b> of the flower value{cityMode ? '' : ' (plus the same split of delivery charge − partner pay)'}</div>}
            {Number(f.commission_pct) === 0 && <div style={{ marginBottom: ".35rem" }}><b>No commission</b>: shops keep 100% of flower sales{cityMode ? '; the city keeps the delivery charge' : ''}. Raise it here later; only new orders change.</div>}
            {examples.map(([items, e]) => (
              <div key={items}>
                On a <b>{money(items)}</b> flower order: customer pays <b>{money(e.total, { exact: true })}</b> · shop {money(e.shop, { exact: true })} · partner {money(e.partner, { exact: true })} · city <b>{money(e.city, { exact: true })}</b> · head office <b>{money(e.hq, { exact: true })}</b>
              </div>
            ))}
            {(e500.city < 0 || e500.platform < 0) && <div><b>Warning:</b> the city loses money on these orders.</div>}
            </div>
          </div>
        </div>

        <div className="section-box stack">
          <h3 style={{ margin: 0 }}>UPI collection</h3>
          <p className="small muted" style={{ margin: 0 }}>Riders show this UPI ID as a QR at the door. The money goes straight to the city account; the city manager ticks each payment “verified” on the Cash &amp; UPI page.</p>
          <div className="form-grid">
            <Input label="City UPI ID" placeholder="siddipet.phoolwala@sbi" value={f.upi_id || ''} onChange={set('upi_id')} hint="name@bank" />
            <Input label="Account name shown to customers" placeholder="LocalPhoolwala Siddipet" value={f.upi_name || ''} onChange={set('upi_name')} />
          </div>
        </div>

        <div className="section-box stack">
          <h3 style={{ margin: 0 }}>City</h3>
          <div className="form-grid">
            <Input label="Code" hint="2–5 capital letters, e.g. SDP" required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} />
            <Input label="City name" required value={f.name} onChange={set('name')} />
            <Input label="District" required value={f.district} onChange={set('district')} />
            <Input label="State" required value={f.state} onChange={set('state')} />
            <Select label="Status" value={f.status} onChange={set('status')} options={[{ value: 'active', label: 'Active — taking orders' }, { value: 'paused', label: 'Paused — no new orders' }]} />
          </div>
        </div>

        <div className="section-box stack">
          <h3 style={{ margin: 0 }}>Service area</h3>
          <div className="form-grid">
            {num('service_radius_km', 'City radius (km)', 'Customers inside this circle belong to the city', '0.1')}
            {num('shop_radius_km', 'Shops shown within (km)', 'of the customer', '0.1')}
            {num('agent_radius_km', 'Partners offered within (km)', 'of the shop', '0.1')}
          </div>
          <div className="small muted">Move the map so the pin is on the city centre · {Number(f.center_lat).toFixed(5)}, {Number(f.center_lng).toFixed(5)}</div>
          <LocationPicker value={{ lat: Number(f.center_lat), lng: Number(f.center_lng) }} onChange={(p) => setF((x) => ({ ...x, center_lat: p.lat, center_lng: p.lng }))} />
        </div>

        <div className="section-box stack">
          <h3 style={{ margin: 0 }}>Franchise owner</h3>
          <div className="form-grid">
            <Input label="Owner name" value={f.owner_name || ''} onChange={set('owner_name')} />
            <Input label="Owner phone" inputMode="numeric" maxLength={10} value={f.owner_phone || ''} onChange={set('owner_phone')} />
            <Input label="Agreement start" type="date" value={f.agreement_start ? String(f.agreement_start).slice(0, 10) : ''} onChange={set('agreement_start')} />
          </div>
        </div>

        {initial && (
          <>
            <div>
              <h3>City admins</h3>
              <DataTable rows={initial.admins} empty="No admins yet — add one under City admins" columns={[
                { key: 'name', label: 'Name' }, { key: 'email', label: 'Email' }, { key: 'role', label: 'Role' },
                { key: 'is_active', label: 'Active', render: (a) => (a.is_active ? 'Yes' : 'No') },
                { key: 'last_login_at', label: 'Last sign-in', render: (a) => (a.last_login_at ? fmtDateTime(a.last_login_at) : 'never') },
              ]} />
            </div>
            <div>
              <h3>Fee change history</h3>
              <DataTable rows={initial.fee_history} empty="No changes yet" columns={[
                { key: 'changed_at', label: 'When', render: (h) => fmtDateTime(h.changed_at) },
                { key: 'field', label: 'Setting', render: (h) => FIELD[h.field] || h.field },
                { key: 'old_value', label: 'From', render: (h) => h.old_text ?? h.old_value }, { key: 'new_value', label: 'To', render: (h) => h.new_text ?? h.new_value },
                { key: 'changed_by_name', label: 'By' },
              ]} />
            </div>
          </>
        )}
        <div className="tiny muted">Radius check: city {km(f.service_radius_km)}, shops {km(f.shop_radius_km)}, partners {km(f.agent_radius_km)}.</div>
      </div>
    </Modal>
  );
}

/** Delivery charge by order size: rising "up to" limits, the last row is "above" */
function SlabEditor({ slabs, onChange }) {
  const set = (i, k, v) => onChange(slabs.map((x, j) => (j === i ? { ...x, [k]: v === '' ? '' : Number(v) } : x)));
  const add = () => {
    const last = slabs[slabs.length - 1];
    const prevUp = slabs.length > 1 ? Number(slabs[slabs.length - 2].up_to) : 0;
    onChange([...slabs.slice(0, -1), { up_to: prevUp ? prevUp * 2 : 500, fee: last.fee }, last]);
  };
  const remove = (i) => {
    const next = slabs.filter((_, j) => j !== i);
    if (next.length) next[next.length - 1] = { ...next[next.length - 1], up_to: null };
    onChange(next);
  };
  if (!slabs.length) {
    return (
      <div className="row between wrap section-sub">
        <span className="small muted">Same delivery fee for every order.</span>
        <Button size="sm" variant="secondary" onClick={() => onChange(SUGGESTED_SLABS)}>Charge by order size (₹29 / ₹39 / ₹59 / ₹69)</Button>
      </div>
    );
  }
  const rows = slabRows(slabs);
  return (
    <div className="section-sub stack" style={{ gap: '.5rem' }}>
      <div className="row between wrap">
        <b>Delivery charge by order size</b>
        <span className="small muted">Decided by the flowers total (items only)</span>
      </div>
      <div className="slab-table" role="table" aria-label="Delivery charge slabs">
        {slabs.map((sl, i) => (
          <div key={i} className="slab-row" role="row">
            <span className="small" role="cell" style={{ minWidth: 130 }}>{rows[i].label}</span>
            {sl.up_to !== null
              ? <label className="small" role="cell">Up to ₹ <input className="input" type="number" min="1" step="1" value={sl.up_to} aria-label={`Slab ${i + 1} up to`} onChange={(e) => set(i, 'up_to', e.target.value)} /></label>
              : <span className="small muted" role="cell">and above</span>}
            <label className="small" role="cell">Fee ₹ <input className="input" type="number" min="0" step="1" value={sl.fee} aria-label={`Slab ${i + 1} fee`} onChange={(e) => set(i, 'fee', e.target.value)} /></label>
            {slabs.length > 1 ? <Button size="sm" variant="ghost" onClick={() => remove(i)} aria-label={`Remove slab ${i + 1}`}>Remove</Button> : <span />}
          </div>
        ))}
      </div>
      <div className="row wrap">
        {slabs.length < 10 && <Button size="sm" variant="secondary" onClick={add}>+ Add slab</Button>}
        <Button size="sm" variant="ghost" onClick={() => onChange([])}>Use one flat fee instead</Button>
      </div>
    </div>
  );
}
