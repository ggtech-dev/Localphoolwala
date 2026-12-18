// Building blocks shared by the city admin and head-office consoles.
import { useEffect, useState } from 'react';
import { useData } from './hooks.js';
import {
  Async, Badge, Button, DataTable, DateRange, DispatchStatus, Empty, Modal, OrderStatus, ReasonDialog,
  Segmented, Select, Stat, downloadCsv, useAction, Loading, ErrorBox,
} from './ui.jsx';
import { MapView } from './map.jsx';
import { ColumnChart, MoneySplit } from './charts.jsx';
import { Bill, OrderItems, Timeline } from './orders.jsx';
import { money, fmtDateTime, fmtTime, fmtDay, km, todayIST, PAYMENT, ago } from './format.js';

const OPEN = ['placed', 'accepted', 'ready', 'picked_up'];
const n = (v) => Number(v) || 0;
const sum = (rows, k) => rows.reduce((s, r) => s + n(r[k]), 0);
const r2 = (v) => Math.round(v * 100) / 100;
const addr = (a) => (a ? [a.line1, a.landmark, a.city, a.pincode].filter(Boolean).join(', ') + (a.contact_phone ? ` · ${a.contact_name || ''} ${a.contact_phone}` : '') : '');

// ---------------------------------------------------------------------------
// One order, everything about it. `manage` enables partner assignment / re-dispatch (city admin).
// ---------------------------------------------------------------------------
export function OrderDrawer({ api, base, id, onClose, manage = false }) {
  const st = useData(() => (id ? api.get(`${base}/orders/${id}`) : Promise.resolve(null)), [id], { pollMs: id ? 8000 : 0 });
  const [run, busy] = useAction();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [agentId, setAgentId] = useState('');
  const o = st.data;
  const title = o ? `Order ${o.order_no}` : 'Order';
  const canDispatch = manage && o && ['accepted', 'ready'].includes(o.status) && !o.agent_id;
  const pooja = o?.source === 'price_request';   // agreed price: never offered to riders automatically
  return (
    <Modal open={Boolean(id)} title={title} onClose={onClose} wide
      footer={o && OPEN.includes(o.status) ? (
        <>
          {canDispatch && !pooja && <Button variant="secondary" loading={busy} onClick={() => run(async () => { const r = await api.post(`${base}/orders/${o.id}/redispatch`); st.reload(); return r; }, 'Sent to nearby partners again')}>Send to partners again</Button>}
          <Button variant="danger" onClick={() => setCancelOpen(true)}>Cancel order</Button>
        </>
      ) : null}>
      {!o && st.loading && <Loading />}
      {!o && st.error && <ErrorBox error={st.error} onRetry={st.reload} />}
      {o && (
        <div className="stack">
          <div className="row wrap between">
            <div className="row wrap">
              <OrderStatus status={o.status} lg />
              {OPEN.includes(o.status) && <DispatchStatus status={o.dispatch_status} />}
              <Badge>Chose: {PAYMENT[o.payment_method] || o.payment_method}</Badge>
              {o.collected_via && <Badge tone={VIA[o.collected_via]?.tone}>Paid by {VIA[o.collected_via]?.label}</Badge>}
              {o.collected_via === 'upi' && (o.upi_verified_at ? <Badge tone="green">UPI verified</Badge> : <Badge tone="gold">UPI not verified</Badge>)}
              {o.delivery_fee_to === 'franchise' && <Badge tone="violet">Delivery charge → city</Badge>}
              {o.franchise_code && <Badge tone="dark">{o.franchise_code}</Badge>}
            </div>
            <span className="muted small">Placed {fmtDateTime(o.placed_at)}</span>
          </div>
          {pooja && <div className="alert warn">🪔 <span><b>Pooja order · deliver on {fmtDay(o.scheduled_for)}, {o.scheduled_slot}.</b> Price agreed with the customer{Number(o.discount) > 0 ? ` (bargain discount ${money(o.discount, { exact: true })})` : ''}. This order is never offered to riders automatically{manage ? ' — choose the rider below' : ''}.</span></div>}
          {o.cancel_reason && <div className="alert error">Cancelled by {o.cancelled_by}: {o.cancel_reason}</div>}
          {o.group && (
            <div className="card flat stack" style={{ gap: '.5rem' }}>
              <div className="row wrap between">
                <b>🛵 Combined order · {o.group.live_count} of {o.group.size} shops · one rider, one OTP</b>
                <span className="small">Customer pays <b>{money(o.group.total, { exact: true })}</b> <span className="muted">(items {money(o.group.items_total, { exact: true })} + delivery {money(o.group.delivery_fee, { exact: true })} on the lead order)</span></span>
              </div>
              {o.group.parts.map((p) => (
                <div key={p.id} className="row wrap between small" style={{ padding: '.45rem .6rem', borderRadius: 10, background: p.id === o.id ? 'var(--brand-50, #fff7ed)' : 'var(--fill)' }}>
                  <span><b className="nowrap">{p.order_no}</b>{p.is_lead && <Badge tone="blue">lead · rider pay</Badge>}{p.id === o.id && <Badge>this order</Badge>} · {p.shop_name} · <a href={`tel:${p.shop_phone}`}>{p.shop_phone}</a></span>
                  <span className="row" style={{ gap: '.5rem' }}><span className="muted">{p.items.length} items · {money(p.items_total)}</span><OrderStatus status={p.status} /></span>
                </div>
              ))}
              <div className="tiny muted">Cancelling here cancels only this shop&apos;s part; the delivery charge moves to the remaining shops. Assigning a partner gives them every part.</div>
            </div>
          )}

          <div className="grid-3">
            <div className="card flat"><div className="tiny muted strong">CUSTOMER</div><div className="strong">{o.customer_name}</div><div className="small"><a href={`tel:${o.customer_phone}`}>{o.customer_phone}</a></div>{o.address?.contact_phone && o.address.contact_phone !== o.customer_phone && <div className="small">Receiver: {o.address.contact_name} · <a href={`tel:${o.address.contact_phone}`}>{o.address.contact_phone}</a></div>}<div className="small muted">{addr(o.address)}</div></div>
            <div className="card flat"><div className="tiny muted strong">SHOP · {o.shop_code}</div><div className="strong">{o.shop_name}</div><div className="small"><a href={`tel:${o.shop_phone}`}>{o.shop_phone}</a></div><div className="small muted">{o.shop_address}</div></div>
            <div className="card flat"><div className="tiny muted strong">DELIVERY PARTNER</div>
              {o.agent_name ? <><div className="strong">{o.agent_name} <span className="muted small">{o.agent_code}</span></div><div className="small"><a href={`tel:${o.agent_phone}`}>{o.agent_phone}</a></div><div className="small muted">{o.agent_vehicle_number || ''} {o.agent_location_at ? `· seen ${ago(o.agent_location_at)}` : ''}</div></>
                : <div className="muted small">Not assigned yet</div>}
            </div>
          </div>

          {canDispatch && (
            <div className="card flat">
              <div className="strong">{pooja ? 'Choose the delivery partner for this pooja order' : 'Assign a delivery partner yourself'}</div>
              <div className="row wrap mt">
                <Select className="grow" value={agentId} onChange={(e) => setAgentId(e.target.value)}
                  options={[{ value: '', label: o.free_partners?.length ? 'Choose a free partner' : 'No free partners' },
                    ...(o.free_partners || []).map((a) => ({ value: a.id, label: `${a.name} · ${a.is_online ? 'online' : 'offline'}${a.distance_km != null ? ` · ${km(a.distance_km)} from shop` : ''}` }))]} />
                <Button disabled={!agentId} loading={busy} onClick={() => run(async () => { await api.post(`${base}/orders/${o.id}/assign`, { agent_id: Number(agentId) }); setAgentId(''); st.reload(); }, 'Partner assigned')}>Assign</Button>
              </div>
            </div>
          )}

          <div className="grid-2" style={{ alignItems: "start" }}>
            <div className="stack">
              <h3>Items</h3>
              <OrderItems items={o.items} />
              <Bill order={o} showSplit />
              <div className="kv small">
                <dt>Distance</dt><dd>{km(o.distance_km)}</dd>
                {o.shop_rating && <><dt>Rating</dt><dd>Shop {o.shop_rating}★ · Partner {o.agent_rating ?? '–'}★ {o.rating_comment ? `“${o.rating_comment}”` : ''}</dd></>}
                {o.customer_note && <><dt>Customer note</dt><dd>{o.customer_note}</dd></>}
              </div>
            </div>
            <div className="stack">
              <MapView markers={[
                { id: 'shop', kind: 'shop', lat: o.shop_lat, lng: o.shop_lng, popup: o.shop_name },
                { id: 'drop', kind: 'drop', lat: o.drop_lat, lng: o.drop_lng, popup: o.customer_name },
                ...(o.agent_lat && OPEN.includes(o.status) ? [{ id: 'agent', kind: 'busy', lat: o.agent_lat, lng: o.agent_lng, popup: o.agent_name }] : []),
              ]} route />
              <h3>Timeline</h3>
              <Timeline events={o.events} />
            </div>
          </div>

          {o.offers?.length > 0 && (
            <>
              <h3>Offers to delivery partners</h3>
              <DataTable rowKey="offered_at" rows={o.offers.map((x, i) => ({ ...x, offered_at: `${x.offered_at}-${i}`, at: x.offered_at }))} columns={[
                { key: 'round', label: 'Round', num: true },
                { key: 'agent_name', label: 'Partner' },
                { key: 'distance_km', label: 'Distance', num: true, render: (x) => km(x.distance_km) },
                { key: 'status', label: 'Result', render: (x) => <Badge tone={{ accepted: 'green', declined: 'red', expired: 'gold', withdrawn: '' }[x.status] || 'blue'}>{x.status}</Badge> },
                { key: 'at', label: 'Sent', render: (x) => fmtTime(x.at) },
                { key: 'responded_at', label: 'Answered', render: (x) => (x.responded_at ? fmtTime(x.responded_at) : '–') },
              ]} />
            </>
          )}
        </div>
      )}
      <ReasonDialog open={cancelOpen} title={`Cancel ${o?.order_no || ''}`} confirmText="Cancel order" onClose={() => setCancelOpen(false)}
        presets={['Customer asked to cancel', 'Shop cannot fulfil', 'No delivery partner available', 'Wrong address']}
        onConfirm={(reason) => run(async () => { await api.post(`${base}/orders/${o.id}/cancel`, { reason }); st.reload(); }, 'Order cancelled')} />
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Orders list with filters (status, dates, search, optional city filter)
// ---------------------------------------------------------------------------
const STATUS_TABS = [
  { value: 'open', label: 'Live' }, { value: 'need_partner', label: 'Need partner' }, { value: 'all', label: 'All' },
  { value: 'delivered', label: 'Delivered' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'rejected', label: 'Rejected' },
];

/** City filter for head office: one dropdown (scales to many cities), 'All cities' first */
export function CityTabs({ franchises, value, onChange }) {
  return (
    <label className="city-pick">
      <span className="city-pick-label">City</span>
      <select aria-label="City" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
        <option value="">All cities</option>
        {franchises.map((x) => <option key={x.id} value={String(x.id)}>{x.name}{x.code ? ` (${x.code})` : ''}</option>)}
      </select>
    </label>
  );
}

export function OrdersBrowser({ api, base, manage = false, franchises = null, initialStatus = 'all', onCity }) {
  const [status, setStatus] = useState(initialStatus);
  const [range, setRange] = useState({ from: todayIST(-6), to: todayIST() });
  const [q, setQ] = useState('');
  // Head office: one city at a time (remembered), or all cities together
  const [fidSaved, setFidState] = useState(() => localStorage.getItem('phoolwala.orders.city') || '');
  const fid = franchises ? fidSaved : '';
  const setFid = (v) => { setFidState(v); localStorage.setItem('phoolwala.orders.city', v); };
  const city = franchises?.find((x) => String(x.id) === String(fid));
  useEffect(() => { onCity?.(city || null); }, [city?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(null);
  const qs = new URLSearchParams({ status, from: range.from, to: range.to, ...(q.trim() ? { q: q.trim() } : {}), ...(fid ? { franchise_id: fid } : {}) });
  const st = useData(() => api.get(`${base}/orders?${qs}`), [qs.toString()], { pollMs: 15000 });
  const tabs = manage ? STATUS_TABS : STATUS_TABS.filter((t) => t.value !== 'need_partner');
  const cols = [
    { key: 'order_no', label: 'Order', render: (o) => <><b className="nowrap">{o.order_no}</b>{o.group_size > 1 && <div className="nowrap"><Badge tone="blue">🛵 {o.group_size} shops{o.group_lead_id === o.id ? ' · lead' : ''}</Badge></div>}{o.source === 'price_request' && <div className="nowrap"><Badge tone="violet">🪔 Pooja · {fmtDay(o.scheduled_for)}</Badge></div>}</> },
    ...(franchises && !fid ? [{ key: 'franchise_code', label: 'City' }] : []),
    { key: 'placed_at', label: 'Placed', render: (o) => <span className="nowrap">{fmtDateTime(o.placed_at)}</span>, csv: (o) => fmtDateTime(o.placed_at) },
    { key: 'customer_name', label: 'Customer' },
    { key: 'shop_name', label: 'Shop' },
    { key: 'item_names', label: 'Items', render: (o) => <span className="ellipsis" style={{ display: 'inline-block', maxWidth: 220 }} title={o.item_names}>{o.item_names}</span> },
    { key: 'status', label: 'Status', render: (o) => <OrderStatus status={o.status} /> },
    { key: 'agent_name', label: 'Partner', render: (o) => o.agent_name || (OPEN.includes(o.status) ? <DispatchStatus status={o.dispatch_status} /> : '–') },
    { key: 'total', label: 'Total', num: true, render: (o) => money(o.total) },
  ];
  const rows = st.data || [];
  const delivered = rows.filter((o) => o.status === 'delivered');
  return (
    <div className="stack">
      {franchises && <CityTabs franchises={franchises} value={fid} onChange={setFid} />}
      <div className="row wrap between">
        <Segmented value={status} onChange={setStatus} options={tabs} />
        <div className="row wrap">
          <input className="input" style={{ width: 220 }} placeholder="Order no., customer, shop…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search orders" />
        </div>
      </div>
      <div className="row wrap between">
        <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
        <Button variant="secondary" size="sm" disabled={!rows.length} onClick={() => downloadCsv(`orders_${range.from}_${range.to}.csv`, [...cols, { key: 'items_total', label: 'Items total' }, { key: 'delivery_fee', label: 'Delivery fee' }, { key: 'shop_earning', label: 'Shop earning' }, { key: 'agent_earning', label: 'Partner earning' }, { key: 'franchise_earning', label: 'Franchise earning' }, { key: 'hq_earning', label: 'HQ earning' }], rows)}>Export CSV</Button>
      </div>
      <Async state={st}>
        {() => (
          <>
            <div className="small muted">{city ? <b>{city.name}: </b> : franchises ? <b>All cities: </b> : null}{rows.length} orders · {delivered.length} delivered · delivered sales <b>{money(sum(delivered, 'total'), { exact: true })}</b></div>
            <DataTable rows={rows} columns={cols} onRowClick={(o) => setOpen(o.id)} empty="No orders match these filters" />
          </>
        )}
      </Async>
      <OrderDrawer api={api} base={base} id={open} manage={manage} onClose={() => { setOpen(null); st.reload(); }} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Report: summary, money split (with built-in reconciliation check), daily chart, tables
// ---------------------------------------------------------------------------
export function ReportView({ data, filePrefix = 'report', showFranchises = false }) {
  const { summary: s, daily, shops, agents, top_products: top, franchises } = data;
  const parts = [
    { label: 'Shops', value: s.shop_earnings },
    { label: 'Delivery partners', value: s.agent_earnings },
    { label: 'Franchise', value: s.franchise_earnings },
    { label: 'Head office', value: s.hq_earnings },
  ];
  const splitTotal = r2(parts.reduce((t, p) => t + n(p.value), 0));
  const checks = [
    { label: 'Shop + partner + franchise + head office = delivered sales', ok: splitTotal === r2(n(s.gross_sales)), detail: `${money(splitTotal, { exact: true })} vs ${money(s.gross_sales, { exact: true })}` },
    { label: 'Items + delivery fees = delivered sales', ok: r2(n(s.items_total) + n(s.delivery_fees)) === r2(n(s.gross_sales)), detail: `${money(n(s.items_total) + n(s.delivery_fees), { exact: true })}` },
    { label: 'Commission + fees − partner pay = platform income', ok: r2(n(s.commission) + n(s.delivery_fees) - n(s.agent_earnings)) === r2(n(s.platform_income)), detail: money(s.platform_income, { exact: true }) },
    { label: 'Cash + UPI collected = delivered sales', ok: r2(n(s.cash_collected) + n(s.upi_collected)) === r2(n(s.gross_sales)), detail: `${money(s.cash_collected, { exact: true })} + ${money(s.upi_collected, { exact: true })}` },
    { label: 'Daily rows add up to the period', ok: r2(sum(daily, 'gross_sales')) === r2(n(s.gross_sales)) && sum(daily, 'orders') === n(s.orders), detail: `${sum(daily, 'orders')} orders` },
    { label: 'Shop table adds up to shop earnings', ok: r2(sum(shops, 'shop_earning')) === r2(n(s.shop_earnings)), detail: money(sum(shops, 'shop_earning'), { exact: true }) },
    { label: 'Partner table adds up to partner earnings', ok: r2(sum(agents, 'earnings')) === r2(n(s.agent_earnings)), detail: money(sum(agents, 'earnings'), { exact: true }) },
  ];
  const shopCols = [
    { key: 'code', label: 'Code' }, { key: 'shop_name', label: 'Shop' },
    { key: 'orders', label: 'Orders', num: true }, { key: 'delivered', label: 'Delivered', num: true }, { key: 'cancelled', label: 'Cancelled', num: true },
    { key: 'items_total', label: 'Item sales', num: true, render: (r) => money(r.items_total, { exact: true }) },
    { key: 'commission', label: 'Commission', num: true, render: (r) => money(r.commission, { exact: true }) },
    { key: 'shop_earning', label: 'Shop earning', num: true, render: (r) => money(r.shop_earning, { exact: true }) },
    { key: 'rating', label: 'Rating', num: true, render: (r) => (r.rating ? `${r.rating}★` : '–') },
  ];
  const agentCols = [
    { key: 'code', label: 'Code' }, { key: 'name', label: 'Partner' },
    { key: 'deliveries', label: 'Deliveries', num: true },
    { key: 'distance_km', label: 'Distance', num: true, render: (r) => km(r.distance_km) },
    { key: 'earnings', label: 'Earnings', num: true, render: (r) => money(r.earnings, { exact: true }) },
    { key: 'cash_amount', label: '💵 Cash', num: true, render: (r) => money(r.cash_amount, { exact: true }) },
    { key: 'upi_amount', label: '📱 UPI', num: true, render: (r) => money(r.upi_amount, { exact: true }) },
    { key: 'cash_in_hand', label: 'Cash in hand (now)', num: true, render: (r) => money(r.cash_in_hand, { exact: true }) },
    { key: 'rating', label: 'Rating', num: true, render: (r) => (r.rating ? `${r.rating}★` : '–') },
  ];
  const topCols = [
    { key: 'name', label: 'Flower' }, { key: 'unit_label', label: 'Unit' },
    { key: 'quantity', label: 'Qty', num: true }, { key: 'orders', label: 'Orders', num: true },
    { key: 'sales', label: 'Sales', num: true, render: (r) => money(r.sales, { exact: true }) },
  ];
  const fCols = [
    { key: 'code', label: 'Code' }, { key: 'name', label: 'City' },
    { key: 'delivery_fee', label: 'Fee', num: true, render: (r) => money(r.delivery_fee) },
    { key: 'delivery_fee_to', label: 'Fee to', render: (r) => (r.delivery_fee_to === 'franchise' ? <Badge tone="violet">City</Badge> : <Badge>Shared</Badge>), csv: (r) => r.delivery_fee_to },
    { key: 'shops_approved', label: 'Shops', num: true }, { key: 'agents_approved', label: 'Partners', num: true },
    { key: 'orders', label: 'Orders', num: true }, { key: 'delivered', label: 'Delivered', num: true },
    { key: 'gross_sales', label: 'Sales', num: true, render: (r) => money(r.gross_sales, { exact: true }) },
    { key: 'franchise_earnings', label: 'Franchise', num: true, render: (r) => money(r.franchise_earnings, { exact: true }) },
    { key: 'hq_earnings', label: 'Head office', num: true, render: (r) => money(r.hq_earnings, { exact: true }) },
  ];
  const foot = (rows, keys, exact = true) => Object.fromEntries(keys.map((k) => [k, k.match(/orders|delivered|cancelled|deliveries|quantity|shops_approved|agents_approved/) ? sum(rows, k) : money(sum(rows, k), { exact })]));
  const csvBtn = (name, cols, rows) => <Button variant="ghost" size="sm" disabled={!rows.length} onClick={() => downloadCsv(`${filePrefix}_${name}_${s.from}_${s.to}.csv`, cols, rows)}>CSV</Button>;

  return (
    <div className="stack" style={{ gap: '1.25rem' }}>
      <div className="stats">
        <Stat accent label="Delivered sales" value={money(s.gross_sales, { exact: true })} sub={`${s.delivered} of ${s.orders} orders delivered`} icon="rupee" />
        <Stat label="Platform income" value={money(s.platform_income, { exact: true })} sub={`commission ${money(s.commission, { exact: true })} + fees ${money(s.delivery_fees, { exact: true })} − partners`} icon="wallet" />
        <Stat label="Average order" value={money(s.avg_order_value, { exact: true })} sub={`avg. delivery ${s.avg_delivery_minutes} min`} icon="receipt" />
        <Stat label="Completed" value={`${s.completion_rate_pct}%`} sub={`${s.cancelled} cancelled · ${s.rejected} rejected · ${s.in_progress} live`} icon="check" />
      </div>
      <div className="stats">
        <Stat label="💵 Cash collected" value={money(s.cash_collected, { exact: true })} sub={`${s.cash_orders} orders · riders hand over at the office`} />
        <Stat label="📱 UPI received" value={money(s.upi_collected, { exact: true })} sub={n(s.upi_unverified) > 0 ? `${s.upi_orders} orders · ${money(s.upi_unverified, { exact: true })} not verified yet` : `${s.upi_orders} orders · all verified`} />
        <Stat label="Delivery charges" value={money(s.delivery_fees, { exact: true })} sub={`partner pay ${money(s.agent_earnings, { exact: true })}`} />
        <Stat label="City earnings" value={money(s.franchise_earnings, { exact: true })} sub={`head office ${money(s.hq_earnings, { exact: true })}`} />
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-head"><h3>Delivered sales by day</h3></div>
          <ColumnChart data={daily.map((d) => ({ day: d.day, value: d.gross_sales }))} format={(v) => money(v)} label="Sales" />
        </div>
        <div className="card stack">
          <div className="card-head"><h3>Where the money went</h3><span className="small muted">{money(s.gross_sales, { exact: true })}</span></div>
          <MoneySplit parts={parts} />
          <hr className="divider" />
          <div className="stack" style={{ gap: '.35rem' }}>
            <div className="tiny muted strong">RECONCILIATION CHECKS</div>
            {checks.map((c) => (
              <div key={c.label} className="row between small">
                <span>{c.ok ? '✅' : '❌'} {c.label}</span><span className="muted num nowrap">{c.detail}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {showFranchises && franchises && (
        <div className="card">
          <div className="card-head"><h3>Cities</h3>{csvBtn('cities', fCols, franchises)}</div>
          <DataTable rowKey="franchise_id" rows={franchises} columns={fCols} footer={{ ...foot(franchises, ['shops_approved', 'agents_approved', 'orders', 'delivered', 'gross_sales', 'franchise_earnings', 'hq_earnings']), delivery_fee: '' }} />
        </div>
      )}

      <div className="card">
        <div className="card-head"><h3>Shops</h3>{csvBtn('shops', shopCols, shops)}</div>
        <DataTable rowKey="shop_id" rows={shops} columns={shopCols} footer={foot(shops, ['orders', 'delivered', 'cancelled', 'items_total', 'commission', 'shop_earning'])} />
      </div>
      <div className="card">
        <div className="card-head"><h3>Delivery partners</h3>{csvBtn('partners', agentCols, agents)}</div>
        <DataTable rowKey="agent_id" rows={agents} columns={agentCols} footer={{ ...foot(agents, ['deliveries', 'earnings', 'cash_amount', 'upi_amount', 'cash_in_hand']), distance_km: km(sum(agents, 'distance_km')) }} />
      </div>
      <div className="card">
        <div className="card-head"><h3>Top flowers</h3>{csvBtn('flowers', topCols, top)}</div>
        <DataTable rowKey="product_id" rows={top} columns={topCols} />
      </div>
      <div className="card">
        <div className="card-head"><h3>Day by day</h3></div>
        <DataTable rowKey="day" rows={daily} columns={[
          { key: 'day', label: 'Day', render: (d) => fmtDay(d.day) },
          { key: 'orders', label: 'Orders', num: true }, { key: 'delivered', label: 'Delivered', num: true }, { key: 'cancelled', label: 'Cancelled', num: true },
          { key: 'gross_sales', label: 'Sales', num: true, render: (d) => money(d.gross_sales, { exact: true }) },
          { key: 'platform_income', label: 'Platform', num: true, render: (d) => money(d.platform_income, { exact: true }) },
          { key: 'franchise_earnings', label: 'Franchise', num: true, render: (d) => money(d.franchise_earnings, { exact: true }) },
          { key: 'hq_earnings', label: 'Head office', num: true, render: (d) => money(d.hq_earnings, { exact: true }) },
        ]} footer={foot(daily, ['orders', 'delivered', 'cancelled', 'gross_sales', 'platform_income', 'franchise_earnings', 'hq_earnings'])} />
      </div>
    </div>
  );
}

/** Report page wrapper: date range (+ optional city) → ReportView */
export function ReportsPage({ api, path, franchises = null, filePrefix }) {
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
      <Async state={st}>{(d) => <ReportView data={d} filePrefix={filePrefix} showFranchises={Boolean(franchises) && !fid} />}</Async>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Activity log
// ---------------------------------------------------------------------------
const ACTION_TONE = { approve: 'green', reject: 'red', suspend: 'dark', reactivate: 'green', cancelled: 'red', payout: 'blue', cash_deposit: 'blue', created: 'green', updated: 'gold', reset_password: 'gold', assigned_partner: 'violet' };
export function AuditTable({ rows, showCity = false }) {
  if (!rows.length) return <Empty icon="📜" title="No activity yet" />;
  return (
    <DataTable rows={rows} columns={[
      { key: 'created_at', label: 'When', render: (r) => fmtDateTime(r.created_at) },
      ...(showCity ? [{ key: 'franchise_name', label: 'City', render: (r) => r.franchise_name || 'All' }] : []),
      { key: 'actor', label: 'By', render: (r) => <span>{r.actor_name || r.admin_name || '—'} <span className="faint tiny">({r.actor_type})</span></span> },
      { key: 'action', label: 'Action', render: (r) => <Badge tone={ACTION_TONE[r.action] || ''}>{r.action.replace(/_/g, ' ')}</Badge> },
      { key: 'entity', label: 'On', render: (r) => `${r.entity}${r.entity_id ? ` #${r.entity_id}` : ''}` },
      { key: 'details', label: 'Details', noSort: true, render: (r) => <span className="small muted">{describe(r.details)}</span> },
    ]} />
  );
}
function describe(d) {
  if (!d || typeof d !== 'object') return '';
  return Object.entries(d).filter(([, v]) => v !== null && v !== undefined && v !== '' && typeof v !== 'object').slice(0, 6).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(' · ');
}

// ---------------------------------------------------------------------------
// Collections: what every rider collected at the door, cash and UPI counted separately.
// Rider rows + an "All riders" total row; click a rider to see their orders.
// canVerify: the city manager ticks UPI payments seen in the city's bank statement.
// ---------------------------------------------------------------------------
const nOrders = (x) => `${x} order${Number(x) === 1 ? "" : "s"}`;
const VIA = { cash: { label: '💵 Cash', tone: 'gold' }, upi: { label: '📱 UPI', tone: 'blue' } };
const MODE_TABS = [{ value: 'all', label: 'All' }, { value: 'cash', label: '💵 Cash' }, { value: 'upi', label: '📱 UPI' }, { value: 'unverified', label: 'UPI to verify' }];

export function CollectionsPage({ api, base, franchises = null, canVerify = false, onVerified }) {
  const [range, setRange] = useState({ from: todayIST(), to: todayIST() });
  const [fid, setFid] = useState('');
  const [rider, setRider] = useState(null);       // { agent_id, name }
  const [mode, setMode] = useState('all');
  const [open, setOpen] = useState(null);
  const [run, busy] = useAction();
  const qs = new URLSearchParams({ from: range.from, to: range.to, ...(fid ? { franchise_id: fid } : {}) });
  const st = useData(() => api.get(`${base}/collections?${qs}`), [qs.toString()], { pollMs: 30000 });

  const setRange2 = (from, to) => { setRange({ from, to }); setRider(null); };
  const verify = (o, verified) => run(() => api.post(`${base}/orders/${o.id}/upi-verify`, { verified }),
    verified ? `${o.order_no}: UPI marked verified` : `${o.order_no}: verification removed`).then(() => { st.reload(); onVerified?.(); }, () => {});

  return (
    <div className="stack">
      <div className="row wrap between">
        <DateRange from={range.from} to={range.to} onChange={setRange2} />
        {franchises && <CityTabs franchises={franchises} value={fid} onChange={(v) => { setFid(v); setRider(null); }} />}
      </div>
      <Async state={st}>
        {(d) => {
          const t = d.totals;
          const showPay = t.partner_pay > 0;
          const multiCity = Boolean(franchises) && !fid;
          const cityName = (id) => franchises?.find((f) => f.id === id)?.name || '';
          const riderCols = [
            { key: 'name', label: 'Rider', render: (r) => <span><b>{r.name}</b><div className="faint tiny nowrap">{r.code}{multiCity ? ` · ${cityName(r.franchise_id)}` : ''}</div></span>, csv: (r) => `${r.name} (${r.code})` },
            { key: 'deliveries', label: 'Deliveries', num: true },
            { key: 'delivery_fees', label: 'Delivery charges', num: true, render: (r) => money(r.delivery_fees, { exact: true }) },
            ...(showPay ? [{ key: 'partner_pay', label: 'Partner pay', num: true, render: (r) => money(r.partner_pay, { exact: true }) }] : []),
            { key: 'cash_amount', label: '💵 Cash', num: true, render: (r) => <span className="nowrap">{money(r.cash_amount, { exact: true })}<div className="faint tiny">{r.cash_orders} order{Number(r.cash_orders) === 1 ? '' : 's'}</div></span>, csv: (r) => r.cash_amount },
            { key: 'upi_amount', label: '📱 UPI', num: true, render: (r) => <span className="nowrap">{money(r.upi_amount, { exact: true })}<div className="faint tiny">{r.upi_orders} order{Number(r.upi_orders) === 1 ? '' : 's'}</div></span>, csv: (r) => r.upi_amount },
            { key: 'order_value', label: 'Total collected', num: true, render: (r) => <b>{money(r.order_value, { exact: true })}</b> },
            { key: 'handed_over', label: 'Cash handed over', num: true, render: (r) => money(r.handed_over, { exact: true }) },
            { key: 'cash_in_hand', label: 'Cash still with rider', num: true, render: (r) => <b style={n(r.cash_in_hand) > 0 ? { color: 'var(--red-700)' } : undefined}>{money(r.cash_in_hand, { exact: true })}</b> },
          ];
          const foot = {
            name: <b>All riders ({d.riders.length})</b>, deliveries: <b>{t.deliveries}</b>,
            delivery_fees: <b>{money(t.delivery_fees, { exact: true })}</b>, partner_pay: <b>{money(t.partner_pay, { exact: true })}</b>,
            cash_amount: <b className="nowrap">{money(t.cash_amount, { exact: true })}<div className="faint tiny">{nOrders(t.cash_orders)}</div></b>,
            upi_amount: <b className="nowrap">{money(t.upi_amount, { exact: true })}<div className="faint tiny">{nOrders(t.upi_orders)}</div></b>,
            order_value: <b>{money(t.order_value, { exact: true })}</b>, handed_over: <b>{money(t.handed_over, { exact: true })}</b>,
            cash_in_hand: <b>{money(t.cash_in_hand, { exact: true })}</b>,
          };
          let orders = d.orders;
          if (rider) orders = orders.filter((o) => o.agent_id === rider.agent_id);
          if (mode === 'cash' || mode === 'upi') orders = orders.filter((o) => o.collected_via === mode);
          if (mode === 'unverified') orders = orders.filter((o) => o.collected_via === 'upi' && !o.upi_verified_at);
          const orderCols = [
            { key: 'order_no', label: 'Order', render: (o) => <b className="nowrap">{o.order_no}</b> },
            ...(multiCity ? [{ key: 'franchise_name', label: 'City' }] : []),
            { key: 'delivered_at', label: 'Delivered', render: (o) => fmtDateTime(o.delivered_at), csv: (o) => fmtDateTime(o.delivered_at) },
            { key: 'agent_name', label: 'Rider' },
            { key: 'customer_name', label: 'Customer' },
            { key: 'collected_via', label: 'Paid by', render: (o) => <Badge tone={VIA[o.collected_via]?.tone}>{VIA[o.collected_via]?.label || o.collected_via}</Badge>, csv: (o) => o.collected_via },
            { key: 'delivery_fee', label: 'Delivery charge', num: true, render: (o) => money(o.delivery_fee, { exact: true }) },
            { key: 'total', label: 'Amount', num: true, render: (o) => <b>{money(o.total, { exact: true })}</b> },
            { key: 'upi_verified_at', label: 'UPI check', noSort: true, csv: (o) => (o.collected_via !== 'upi' ? '' : o.upi_verified_at ? `verified ${fmtDateTime(o.upi_verified_at)}` : 'not verified'),
              render: (o) => o.collected_via !== 'upi' ? <span className="faint tiny">—</span> : canVerify ? (
                <label className="verify-check" onClick={(e) => e.stopPropagation()} title={o.upi_verified_at ? `Verified by ${o.upi_verified_by_name || 'manager'} · ${fmtDateTime(o.upi_verified_at)}` : 'Tick after you see this payment in the city bank account'}>
                  <input type="checkbox" checked={!!o.upi_verified_at} disabled={busy} onChange={(e) => verify(o, e.target.checked)} aria-label={`UPI verified for ${o.order_no}`} />
                  <span className="small">{o.upi_verified_at ? 'Verified' : 'Verify'}</span>
                </label>
              ) : o.upi_verified_at ? <Badge tone="green">Verified</Badge> : <Badge tone="gold">Not verified</Badge> },
          ];
          const shown = { n: orders.length, cash: sum(orders.filter((o) => o.collected_via === 'cash'), 'total'), upi: sum(orders.filter((o) => o.collected_via === 'upi'), 'total') };
          const csvName = `collections_${range.from}_${range.to}`;
          return (
            <>
              <div className="stats">
                <Stat accent label="Total collected" value={money(t.order_value, { exact: true })} sub={`${t.deliveries} deliveries`} icon="wallet" />
                <Stat label="💵 Cash" value={money(t.cash_amount, { exact: true })} sub={nOrders(t.cash_orders)} />
                <Stat label="📱 UPI to city account" value={money(t.upi_amount, { exact: true })} sub={t.upi_unverified_orders ? `${nOrders(t.upi_unverified_orders)} not verified · ${money(t.upi_unverified_amount, { exact: true })}` : `${nOrders(t.upi_orders)} · all verified`} />
                <Stat label="Delivery charges" value={money(t.delivery_fees, { exact: true })} sub={showPay ? `partner pay ${money(t.partner_pay, { exact: true })}` : 'all kept by the city'} />
                <Stat label="Cash still with riders" value={money(t.cash_in_hand, { exact: true })} sub={`handed over in range ${money(t.handed_over, { exact: true })}`} />
              </div>

              <div className="card">
                <div className="card-head">
                  <h3>Rider-wise</h3>
                  <div className="row">
                    <span className="small muted">Click a rider to see their orders</span>
                    <Button variant="secondary" size="sm" disabled={!d.riders.length} onClick={() => downloadCsv(`${csvName}_riders.csv`, riderCols, d.riders)}>Export CSV</Button>
                  </div>
                </div>
                <DataTable rowKey="agent_id" rows={d.riders} columns={riderCols} footer={foot} empty="No rider collected anything in these dates"
                  onRowClick={(r) => setRider((x) => (x?.agent_id === r.agent_id ? null : { agent_id: r.agent_id, name: r.name }))} />
              </div>

              <div className="card">
                <div className="card-head">
                  <h3>{rider ? `${rider.name}'s orders` : 'Every order'}</h3>
                  <div className="row wrap">
                    {rider && <Button variant="ghost" size="sm" onClick={() => setRider(null)}>Show all riders</Button>}
                    <Button variant="secondary" size="sm" disabled={!orders.length} onClick={() => downloadCsv(`${csvName}_orders.csv`, orderCols, orders)}>Export CSV</Button>
                  </div>
                </div>
                <div className="row wrap between" style={{ marginBottom: '.6rem' }}>
                  <Segmented value={mode} onChange={setMode} options={MODE_TABS.map((m) => (m.value === 'unverified' ? { ...m, count: d.orders.filter((o) => o.collected_via === 'upi' && !o.upi_verified_at && (!rider || o.agent_id === rider.agent_id)).length || null } : m))} />
                  <span className="small muted">{shown.n} orders · cash {money(shown.cash, { exact: true })} · UPI {money(shown.upi, { exact: true })}</span>
                </div>
                <DataTable rows={orders} columns={orderCols} onRowClick={(o) => setOpen(o.id)} empty="No orders for this filter" />
              </div>

              {d.deposits.length > 0 && (
                <div className="card">
                  <h3>Cash handed over at the office</h3>
                  <DataTable rows={d.deposits} columns={[
                    { key: 'created_at', label: 'When', render: (x) => fmtDateTime(x.created_at) },
                    { key: 'agent_name', label: 'Rider' },
                    { key: 'recorded_by_name', label: 'Received by' },
                    { key: 'note', label: 'Note' },
                    { key: 'amount', label: 'Amount', num: true, render: (x) => <b>{money(x.amount, { exact: true })}</b> },
                  ]} footer={{ created_at: <b>Total</b>, amount: <b>{money(sum(d.deposits, 'amount'), { exact: true })}</b> }} />
                </div>
              )}
            </>
          );
        }}
      </Async>
      <OrderDrawer api={api} base={base} id={open} onClose={() => { setOpen(null); st.reload(); }} />
    </div>
  );
}
