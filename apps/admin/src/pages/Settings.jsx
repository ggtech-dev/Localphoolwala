import { useState } from 'react';
import { Async, Button, Input, DataTable, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { MapView } from '@phoolwala/shared/map.jsx';
import { money, fmtDateTime, km, moneySplit, DELIVERY_FEE_TO, deliveryFeeFor, slabRows } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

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
      {({ user, franchise: f, fee_history: h }) => {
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
                  <dt>City UPI for collections</dt><dd>{f.upi_id ? <span><b>{f.upi_id}</b> · {f.upi_name}</span> : 'not set — ask head office'}</dd>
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
