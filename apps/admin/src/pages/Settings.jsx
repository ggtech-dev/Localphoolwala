import { useState } from 'react';
import { Async, Badge, Button, Input, DataTable, Textarea, useAction } from '@phoolwala/shared/ui.jsx';
import { UpiTestQr } from '@phoolwala/shared/upi.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { MapView } from '@phoolwala/shared/map.jsx';
import { money, fmtDateTime, km, moneySplit, DELIVERY_FEE_TO, deliveryFeeFor, slabRows } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { usePhotoViewer } from '@phoolwala/shared/viewer.jsx';

const FIELD = {
  delivery_fee: 'Delivery fee', agent_payout: 'Partner pay per delivery', commission_pct: 'Commission %',
  franchise_share_pct: 'City share %', min_order_amount: 'Minimum order',
  delivery_fee_slabs: 'Delivery charge by order size', delivery_fee_to: 'Delivery charge goes to',
};

export default function Settings() {
  useTitle('City settings');
  const st = useData(() => api.get('/admin/me'), []);
  return (
    <Async state={st}>
      {({ user, franchise: f, fee_history: h, upi_request: ur }) => {
        const cityMode = f.delivery_fee_to === 'franchise';
        const sample = 100;
        const slabs = f.delivery_fee_slabs || [];
        const e = moneySplit(sample, deliveryFeeFor(sample, slabs, f.delivery_fee), f.agent_payout, f.commission_pct, f.franchise_share_pct, f.delivery_fee_to);
        const cityPct = (Number(f.commission_pct) * Number(f.franchise_share_pct)) / 100;
        return (
          <div className="stack" style={{ gap: '1.25rem' }}>
            <div className="two-col">
              <div className="card stack">
                <div className="card-head"><h3>{f.name} ({f.code}) — money rules</h3></div>
                <p className="small muted" style={{ margin: 0 }}>Set by LocalPhoolwala head office. Every order freezes these numbers at the moment it is placed.</p>
                <dl className="kv">
                  <dt>Delivery fee (customer pays)</dt><dd>{slabs.length
                    ? <span className="stack" style={{ gap: '.1rem' }}>{slabRows(slabs).map((r) => <span key={r.label}>{r.label}: <b>{money(r.fee)}</b></span>)}</span>
                    : <span><b>{money(f.delivery_fee, { exact: true })}</b> per order</span>}</dd>
                  <dt>Delivery charge goes to</dt><dd><b>{DELIVERY_FEE_TO[f.delivery_fee_to]}</b></dd>
                  <dt>Partner pay</dt><dd>{money(f.agent_payout, { exact: true })} per delivery{cityMode && Number(f.agent_payout) === 0 ? ' (riders are salaried)' : ''}</dd>
                  <dt>Commission on flowers</dt><dd>{Number(f.commission_pct) === 0 ? <span><b>0%</b> (launch offer: shops keep 100%)</span> : `${Number(f.commission_pct)}%`}</dd>
                  <dt>City share</dt><dd>{cityMode ? `commission ${+cityPct.toFixed(2)}% of flowers + the whole delivery charge` : `${Number(f.franchise_share_pct)}% of platform income`}</dd>
                  <dt>City UPI for collections</dt><dd>{f.upi_id ? <span><b>{f.upi_id}</b> · {f.upi_name}</span> : 'not set — request it below'}</dd>
                  <dt>Minimum order</dt><dd>{money(f.min_order_amount)}</dd>
                  <dt>Service area</dt><dd>{km(f.service_radius_km)} around the centre · shops within {km(f.shop_radius_km)} of customer · partners within {km(f.agent_radius_km)} of shop</dd>
                </dl>
                <div className="card flat small">
                  <b>Example: a {money(sample)} flower order</b>
                  <div className="kv mt">
                    <dt>Customer pays</dt><dd>{money(e.total, { exact: true })}</dd>
                    <dt>Shop gets</dt><dd>{money(e.shop, { exact: true })}</dd>
                    <dt>Partner gets</dt><dd>{money(e.partner, { exact: true })}</dd>
                    <dt>City gets</dt><dd><b>{money(e.city, { exact: true })}</b></dd>
                    <dt>Head office gets</dt><dd>{money(e.hq, { exact: true })}</dd>
                  </div>
                </div>
              </div>
              <div className="card stack">
                <div className="card-head"><h3>City centre</h3></div>
                <MapView markers={[{ id: 'c', kind: 'me', lat: f.center_lat, lng: f.center_lng, popup: f.name }]} zoom={13} />
                <ChangePassword email={user.email} />
              </div>
            </div>
            <CityUpi f={f} req={ur} manager={user.role === 'manager'} onDone={st.reload} />
            <div className="card">
              <div className="card-head"><h3>Change history</h3></div>
              <DataTable rowKey="changed_at" rows={h} empty="No changes yet" columns={[
                { key: 'changed_at', label: 'When', render: (r) => fmtDateTime(r.changed_at) },
                { key: 'field', label: 'Setting', render: (r) => FIELD[r.field] || r.field },
                { key: 'old_value', label: 'From', render: (r) => r.old_text ?? r.old_value }, { key: 'new_value', label: 'To', render: (r) => r.new_text ?? r.new_value },
                { key: 'changed_by', label: 'By' },
              ]} />
            </div>
          </div>
        );
      }}
    </Async>
  );
}

/** City UPI: what riders show at the door; changes go to head office for approval */
function CityUpi({ f, req, manager, onDone }) {
  const [form, setForm] = useState(null);   // null = closed
  const [run, busy] = useAction();
  const [uploading, setUploading] = useState(false);
  const pending = req?.status === 'pending';
  const [viewer, view] = usePhotoViewer(api);
  const open = () => setForm({ upi_id: f.upi_id || '', upi_name: f.upi_name || `LocalPhoolwala ${f.name}`, qr_url: f.upi_qr_url || '', note: '' });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const pick = async (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    setUploading(true);
    try { const r = await run(() => api.upload('/admin/upi-request/scanner', file)); setForm((x) => ({ ...x, qr_url: r.url })); } catch { /* toast shown */ } finally { setUploading(false); }
  };
  const send = (e) => { e.preventDefault(); run(() => api.post('/admin/upi-request', form), 'Sent to head office for approval').then(() => { setForm(null); onDone(); }).catch(() => {}); };
  const cancel = () => run(() => api.del('/admin/upi-request'), 'Request cancelled').then(onDone).catch(() => {});
  return (
    <div className="card stack">
      <div className="card-head"><h3>City UPI — customers pay here at the door</h3></div>
      <p className="small muted" style={{ margin: 0 }}>When a customer pays by UPI, the rider's app shows a QR with this UPI ID and the <b>exact order amount</b>.
        The scanner photo is a backup the rider can show if the customer's app cannot read that QR. Changes go to <b>head office</b> first: riders see them only after head office approves.</p>
      <div className="row wrap" style={{ gap: '1.25rem', alignItems: 'flex-start' }}>
        <div className="stack" style={{ gap: '.3rem', minWidth: 220 }}>
          <div className="tiny muted strong">NOW SHOWN TO RIDERS</div>
          {f.upi_id ? <><b>{f.upi_id}</b><span className="small">{f.upi_name}</span></> : <span className="small" style={{ color: 'var(--red-700)' }}>Not set — riders can only take cash for UPI orders</span>}
          {f.upi_id && <div className="tiny muted mt-s">Test: scan with your phone, it should open ₹1 to your account</div>}
          <UpiTestQr upiId={f.upi_id} name={f.upi_name} size={130} />
        </div>
        <div className="stack" style={{ gap: '.3rem' }}>
          <div className="tiny muted strong">SCANNER PHOTO</div>
          {viewer}{f.upi_qr_url ? <a href={f.upi_qr_url} onClick={(e) => { e.preventDefault(); view({ url: f.upi_qr_url, label: 'City UPI scanner' }); }}><img src={f.upi_qr_url} alt="City UPI scanner" style={{ width: 130, height: 130, objectFit: 'contain', borderRadius: 10, border: '1px solid var(--line)' }} /></a> : <span className="small muted">none</span>}
        </div>
      </div>
      {req && (
        <div className={`alert ${req.status === 'rejected' ? 'error' : pending ? 'warn' : req.status === 'approved' ? 'success' : ''}`}>
          <span>{pending ? '⏳' : req.status === 'approved' ? '✅' : req.status === 'rejected' ? '✕' : '↩'}</span>
          <div className="grow small">
            <b>{pending ? 'Waiting for head office' : req.status === 'approved' ? 'Approved by head office' : req.status === 'rejected' ? 'Head office said no' : 'Request cancelled'}</b>
            {' '}<Badge tone={pending ? 'gold' : req.status === 'approved' ? 'green' : 'red'}>{req.upi_id}</Badge> · {req.upi_name}{req.qr_url ? ' · with scanner photo' : ''}
            <div className="muted">Sent {fmtDateTime(req.requested_at)}{req.reviewed_at && !pending ? ` · ${req.reviewed_by_name ? req.reviewed_by_name + ', ' : ''}${fmtDateTime(req.reviewed_at)}` : ''}</div>
            {req.status === 'rejected' && req.reason && <div className="mt-s">Reason: <b>{req.reason}</b></div>}
          </div>
          {pending && manager && <Button size="sm" variant="secondary" loading={busy} onClick={cancel}>Cancel request</Button>}
        </div>
      )}
      {manager && !form && <div><Button variant="secondary" onClick={open}>{f.upi_id ? 'Request a UPI change' : 'Request the city UPI'}</Button></div>}
      {!manager && <p className="small muted" style={{ margin: 0 }}>Only the city manager can request a change.</p>}
      {form && (
        <form className="stack card flat" onSubmit={send}>
          <div className="two-col">
            <div className="stack">
              <Input label="UPI ID" required placeholder="siddipet.phoolwala@sbi" hint="name@bank — the account customer money goes to" value={form.upi_id} onChange={set('upi_id')} />
              <Input label="Account name customers see" required value={form.upi_name} onChange={set('upi_name')} />
              <div className="stack" style={{ gap: '.3rem' }}>
                <label className="small strong">Scanner photo (optional)</label>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} disabled={uploading} />
                <span className="tiny muted">A clear photo of the city's printed UPI scanner (PhonePe / GPay / Paytm business QR). It must be the same account as the UPI ID.</span>
                {form.qr_url && <div className="row" style={{ gap: '.5rem' }}><img src={form.qr_url} alt="Scanner photo" style={{ width: 110, height: 110, objectFit: 'contain', borderRadius: 10, border: '1px solid var(--line)' }} />
                  <Button type="button" size="sm" variant="secondary" onClick={() => setForm({ ...form, qr_url: '' })}>Remove photo</Button></div>}
              </div>
              <Textarea label="Note for head office (optional)" value={form.note} onChange={set('note')} placeholder="e.g. New SBI current account for the Siddipet franchise" />
            </div>
            <div className="stack" style={{ alignItems: 'center' }}>
              <div className="tiny muted strong">TEST BEFORE YOU SEND</div>
              <UpiTestQr upiId={form.upi_id} name={form.upi_name} size={170} />
              <span className="tiny muted" style={{ textAlign: 'center', maxWidth: 220 }}>Scan with your phone: it should show <b>{form.upi_name || 'the account name'}</b> and ₹1. You don't need to pay.</span>
            </div>
          </div>
          <div className="row" style={{ gap: '.5rem', justifyContent: 'flex-end' }}>
            <Button type="button" variant="secondary" onClick={() => setForm(null)}>Back</Button>
            <Button loading={busy || uploading}>Send to head office</Button>
          </div>
        </form>
      )}
    </div>
  );
}

function ChangePassword({ email }) {
  const [f, setF] = useState({ current_password: '', new_password: '' });
  const [run, busy] = useAction();
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.post('/auth/admin/change-password', f); setF({ current_password: '', new_password: '' }); }, 'Password changed'); }}>
      <h3>Your password</h3>
      <input type="hidden" autoComplete="username" value={email} readOnly />
      <Input label="Current password" type="password" autoComplete="current-password" required value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} />
      <Input label="New password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters with a letter and a number" value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} />
      <Button variant="secondary" loading={busy}>Change password</Button>
    </form>
  );
}
