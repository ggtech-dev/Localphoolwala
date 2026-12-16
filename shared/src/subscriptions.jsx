import { tr } from './i18n.jsx';
import { useState } from 'react';
import { Async, Badge, DataTable, DateRange, Empty, Stat, downloadCsv } from './ui.jsx';
import { CityTabs } from './console.jsx';
import { useData } from './hooks.js';
import { money, fmtDay, fmtDateTime, todayIST } from './format.js';

/*
 * Daily pooja flowers — monthly subscription: pieces shared by the city admin and head office consoles.
 */
export const SUB_STATUS = {
  requested: ['New request', 'red'], quoted: ['Price sent · waiting to pay', 'blue'], payment_review: ['Paid · check & activate', 'red'],
  active: ['Active', 'green'], completed: ['Finished', ''], cancelled: ['Cancelled by customer', ''], declined: ['Declined', ''], stopped: ['Stopped', 'gold'],
};
export const SubStatus = ({ s }) => <Badge tone={SUB_STATUS[s.status]?.[1]} dot>{SUB_STATUS[s.status]?.[0] || s.status}</Badge>;
export const DROP_STATUS = { planned: ['To come', 'blue'], packed: ['Packed', 'gold'], delivered: ['Delivered', 'green'], skipped: ['Skipped', ''], missed: ['Missed', 'red'], cancelled: ['Stopped', ''] };
export const DropStatus = ({ status }) => <Badge tone={DROP_STATUS[status]?.[1]}>{tr(DROP_STATUS[status]?.[0] || status)}</Badge>;

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const daysText = (dows = []) => (dows.length === 7 ? 'Every day' : dows.join() === '1,2,3,4,5,6' ? 'Mon–Sat' : dows.map((d) => DOW[d - 1]).join(', '));
export const subQty = (q, i) => (i.unit_grams ? (q * i.unit_grams >= 1000 ? `${Math.round((q * i.unit_grams) / 100) / 10} kg` : `${q * i.unit_grams} g`) : `× ${q}${i.unit_label ? ` (${i.unit_label})` : ''}`);
const n = (v) => Number(v) || 0;

/** Columns of the subscriptions table (city admin & head office) */
export function subColumns({ showCity = false } = {}) {
  return [
    { key: 'sub_no', label: 'Plan', render: (s) => <span className="nowrap strong">{s.sub_no}{s.call_me && !s.called_at && ['requested', 'quoted', 'payment_review', 'active'].includes(s.status) ? <div><Badge tone="red">📞 Call</Badge></div> : null}</span> },
    ...(showCity ? [{ key: 'franchise_name', label: 'City' }] : []),
    { key: 'title', label: 'Pack', render: (s) => <span>{s.icon || '✍️'} {s.title} <span className="muted small">· {s.item_count} items</span></span> },
    { key: 'customer_name', label: 'Customer', render: (s) => <span>{s.customer_name}<div className="muted small">{s.customer_phone}</div></span> },
    { key: 'days_of_week', label: 'Days', render: (s) => <span className="small">{daysText(s.days_of_week)}<div className="muted">{s.time_slot} · {s.months} mo</div></span> },
    { key: 'status', label: 'Status', render: (s) => <SubStatus s={s} /> },
    { key: 'price', label: 'Price', num: true, render: (s) => (s.price ? money(s.price) : <span className="muted">~{money(s.estimate)}</span>) },
    { key: 'pay_method', label: 'Paid by', render: (s) => (s.pay_method ? `${s.pay_method.toUpperCase()}${s.pay_ref ? ` · ${s.pay_ref}` : ''}` : '–') },
    { key: 'left_count', label: 'Mornings', num: true, render: (s) => (s.status === 'active' || s.delivered_count ? `${s.delivered_count} done · ${s.left_count} left` : `${s.deliveries_planned || ''}`) },
    { key: 'next_day', label: 'Next / ends', render: (s) => (s.status === 'active' ? <span className="nowrap small">{fmtDay(s.next_day)}<div className="muted">ends {fmtDay(s.end_date)}</div></span> : fmtDay(s.start_date)) },
    { key: 'shop_name', label: 'Shop · rider', render: (s) => (s.shop_name ? <span className="small">{s.shop_name}<div className="muted">{s.agent_name || 'no rider yet'}</div></span> : '–') },
  ];
}

/** Customer, plan, flowers and money of one subscription (read-only part of the drawer) */
export function SubFacts({ s, team = true }) {
  return (
    <>
      <div className="grid-3">
        <div className="card flat"><div className="tiny muted strong">CUSTOMER</div><div className="strong">{s.customer_name}</div>
          <div className="small"><a href={`tel:${s.customer_phone}`}>📞 {s.customer_phone}</a></div>
          <div className="small muted">{s.address.contact_name} · {s.address.contact_phone}</div>
          <div className="small muted">{[s.address.line1, s.address.landmark, s.address.city, s.address.pincode].filter(Boolean).join(', ')}</div></div>
        <div className="card flat"><div className="tiny muted strong">PLAN</div>
          <div className="strong">{daysText(s.days_of_week)} · {s.time_slot}</div>
          <div className="small">{s.months === 3 ? '3 months (5 % off)' : '1 month'} · {s.deliveries_planned} mornings</div>
          <div className="small muted">Starts {fmtDay(s.start_date)}{s.end_date ? ` · last day ${fmtDay(s.end_date)}` : ''}</div>
          {s.renewed_from_no && <div className="small muted">Renewal of {s.renewed_from_no}</div>}</div>
        <div className="card flat"><div className="tiny muted strong">CUSTOMER NOTE</div><div className="small">{s.customer_note || <span className="muted">No note</span>}</div>
          {s.call_me && <div className="small mt">{s.called_at ? `📞 Called ${fmtDateTime(s.called_at)}` : <Badge tone="red">📞 Customer wants a call</Badge>}</div>}</div>
      </div>
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="card flat">
          <h3>Flowers every morning ({s.items.length})</h3>
          <ul className="small" style={{ margin: 0, paddingLeft: '1.1rem' }}>
            {s.items.map((i) => <li key={i.product_id}>{i.name} <b>{subQty(i.quantity, i)}</b>{team && s.suggested_prices?.[i.product_id] ? <span className="muted"> · catalogue {money(n(s.suggested_prices[i.product_id]) * i.quantity, { exact: true })}</span> : null}</li>)}
          </ul>
          <div className="small muted mt">Estimate shown to the customer: <b>{money(s.estimate)}</b>{s.day_price_now ? ` · city shops' average today ${money(s.day_price_now, { exact: true })} a morning` : ''}</div>
        </div>
        <div className="card flat">
          <h3>Money</h3>
          <dl className="kv">
            <dt>Price (whole period)</dt><dd>{s.price ? money(s.price, { exact: true }) : '–'}</dd>
            <dt>Shop gets per pack</dt><dd>{s.shop_pack_price ? `${money(s.shop_pack_price, { exact: true })} × ${s.deliveries_planned} = ${money(n(s.shop_pack_price) * s.deliveries_planned, { exact: true })}` : '–'}</dd>
            <dt>City keeps</dt><dd>{s.price && s.shop_pack_price ? money(n(s.price) - n(s.shop_pack_price) * s.deliveries_planned - n(s.refund_amount), { exact: true }) : '–'}</dd>
            <dt>Paid by</dt><dd>{s.pay_method ? `${s.pay_method === 'upi' ? 'UPI' : 'Cash'}${s.pay_ref ? ` · UTR ${s.pay_ref}` : ''}${s.paid_claimed_at ? ` · ${fmtDateTime(s.paid_claimed_at)}` : ''}` : '–'}</dd>
            {n(s.refund_amount) > 0 && <><dt>Money back</dt><dd>{money(s.refund_amount, { exact: true })}</dd></>}
            {s.quoted_by_name && <><dt>Price sent by</dt><dd>{s.quoted_by_name} · {fmtDateTime(s.quoted_at)}</dd></>}
            {s.activated_by_name && <><dt>Activated by</dt><dd>{s.activated_by_name} · {fmtDateTime(s.activated_at)}</dd></>}
          </dl>
        </div>
      </div>
      {s.close_reason && <div className="alert">{SUB_STATUS[s.status]?.[0]}: {s.close_reason}</div>}
    </>
  );
}

/** Report: money in, packs delivered, shop dues (one city, or every city for head office) */
export function SubsReport({ api, path, franchises = null, filePrefix = 'subscriptions', onPayShop }) {
  const [range, setRange] = useState({ from: todayIST(-29), to: todayIST() });
  const [fid, setFid] = useState('');
  const qs = new URLSearchParams({ from: range.from, to: range.to, ...(fid ? { franchise_id: fid } : {}) });
  const st = useData(() => api.get(`${path}?${qs}`), [qs.toString()]);
  return (
    <div className="stack">
      <div className="row wrap between">
        <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
        {franchises && <CityTabs franchises={franchises} value={fid} onChange={setFid} />}
      </div>
      <Async state={st}>
        {(d) => {
          const s = d.summary;
          return (
            <div className="stack">
              <div className="stats">
                <Stat accent label="Money in (activated)" value={money(s.collected)} sub={`${s.activated} plans · UPI ${money(s.collected_upi)} · cash ${money(s.collected_cash)}`} icon="rupee" />
                <Stat label="Packs delivered" value={s.packs_delivered} sub={`${s.packs_skipped} skipped · ${s.packs_missed} missed`} icon="flower" />
                <Stat label="Shops earned" value={money(s.shop_cost, { exact: true })} sub={`paid ${money(s.shop_paid, { exact: true })} · still due ${money(s.shop_due, { exact: true })}`} icon="store" />
                <Stat label="Active plans" value={s.active} sub={`${s.ending_soon} ending in 3 days · ${s.packs_tomorrow} packs tomorrow`} icon="calendar" />
              </div>
              <div className="grid-3">
                <div className="card flat"><div className="tiny muted strong">WAITING ON THE TEAM</div><div className="strong">{s.requested} new · {s.payment_review} to activate</div><div className="small muted">asked for a call: {s.call_me}</div></div>
                <div className="card flat"><div className="tiny muted strong">PAID FOR MORNINGS STILL TO COME</div><div className="strong">{money(s.prepaid_ahead)}</div><div className="small muted">advance money the city still owes in flowers</div></div>
                <div className="card flat"><div className="tiny muted strong">MONEY BACK (STOPPED PLANS)</div><div className="strong">{money(s.refunds, { exact: true })}</div><div className="small muted">prices waiting for the customer to pay: {s.quoted}</div></div>
              </div>
              {franchises && !fid && d.cities && (
                <div className="card">
                  <div className="card-head"><h3>By city</h3></div>
                  <DataTable rows={d.cities} columns={[
                    { key: 'name', label: 'City', render: (c) => <b>{c.name} <span className="muted small">{c.code}</span></b> },
                    { key: 'active', label: 'Active', num: true },
                    { key: 'requested', label: 'New', num: true, render: (c) => (n(c.requested) + n(c.payment_review) ? <b>{n(c.requested) + n(c.payment_review)}</b> : 0) },
                    { key: 'activated', label: 'Activated', num: true },
                    { key: 'collected', label: 'Money in', num: true, render: (c) => money(c.collected) },
                    { key: 'packs_delivered', label: 'Packs', num: true },
                    { key: 'shop_cost', label: 'Shops earned', num: true, render: (c) => money(c.shop_cost) },
                    { key: 'shop_due', label: 'Shop dues', num: true, render: (c) => money(c.shop_due) },
                    { key: 'refunds', label: 'Money back', num: true, render: (c) => money(c.refunds) },
                  ]} />
                </div>
              )}
              <div className="grid-2" style={{ alignItems: 'start' }}>
                <div className="card" style={{ minWidth: 0 }}>
                  <div className="card-head"><h3>Shops: packs and money due</h3>
                    <button type="button" className="btn ghost sm" onClick={() => downloadCsv(`${filePrefix}_subscription_shops_${range.from}_${range.to}.csv`,
                      [['shop_name', 'Shop'], ['packs', 'Packs (period)'], ['earned', 'Earned (period)'], ['packs_all', 'Packs (all)'], ['earned_all', 'Earned (all)'], ['paid_all', 'Paid'], ['due', 'Due']].map(([key, label]) => ({ key, label })), d.shops)}>⬇ CSV</button></div>
                  {d.shops.length ? <DataTable rows={d.shops} rowKey="shop_id" columns={[
                    { key: 'shop_name', label: 'Shop', render: (x) => <b>{x.shop_name}{franchises ? <span className="muted small"> · {x.franchise_code}</span> : null}</b> },
                    { key: 'packs', label: 'Packs', num: true },
                    { key: 'earned', label: 'Earned', num: true, render: (x) => money(x.earned, { exact: true }) },
                    { key: 'paid_all', label: 'Paid (all time)', num: true, render: (x) => money(x.paid_all, { exact: true }) },
                    { key: 'due', label: 'Due now', num: true, render: (x) => (n(x.due) > 0 ? <b>{money(x.due, { exact: true })}</b> : '₹0') },
                    ...(onPayShop ? [{ key: 'pay', label: '', render: (x) => (n(x.due) > 0 ? <button type="button" className="btn sm secondary" onClick={(e) => { e.stopPropagation(); onPayShop(x, st.reload); }}>Pay shop</button> : null) }] : []),
                  ]} /> : <Empty icon="🌼" title="No packs yet" />}
                </div>
                <div className="card" style={{ minWidth: 0 }}>
                  <div className="card-head"><h3>Plans by pack</h3></div>
                  {d.packs.length ? <DataTable rows={d.packs} rowKey="pack" columns={[
                    { key: 'pack', label: 'Pack' }, { key: 'subscriptions', label: 'Plans', num: true }, { key: 'amount', label: 'Money in', num: true, render: (x) => money(x.amount) },
                  ]} /> : <Empty icon="🌼" title="No plans activated in these dates" />}
                  <h3 className="mt">Shop payments</h3>
                  {d.payouts.length ? <DataTable rows={d.payouts} columns={[
                    { key: 'created_at', label: 'When', render: (p) => <span className="small nowrap">{fmtDateTime(p.created_at)}</span> },
                    { key: 'shop_name', label: 'Shop' }, { key: 'method', label: 'How', render: (p) => `${p.method.toUpperCase()}${p.reference ? ` · ${p.reference}` : ''}` },
                    { key: 'amount', label: 'Amount', num: true, render: (p) => money(p.amount, { exact: true }) },
                  ]} /> : <p className="muted small">No payments to shops yet.</p>}
                </div>
              </div>
              {d.daily.length > 0 && (
                <div className="card">
                  <div className="card-head"><h3>Mornings</h3></div>
                  <DataTable rows={[...d.daily].reverse()} rowKey="day" columns={[
                    { key: 'day', label: 'Day', render: (x) => fmtDay(x.day) },
                    { key: 'delivered', label: 'Delivered', num: true }, { key: 'skipped', label: 'Skipped', num: true },
                    { key: 'missed', label: 'Missed', num: true, render: (x) => (x.missed ? <b style={{ color: 'var(--red-700)' }}>{x.missed}</b> : 0) },
                  ]} />
                </div>
              )}
            </div>
          );
        }}
      </Async>
    </div>
  );
}
