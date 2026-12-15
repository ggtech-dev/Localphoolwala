import { useEffect, useRef, useState } from 'react';
import { Async, Button, Empty, OrderStatus, ReasonDialog, Segmented, Switch, useAction, Modal, Avatar, Badge } from '@phoolwala/shared/ui.jsx';
import { useData, chime, useNow } from '@phoolwala/shared/hooks.js';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { Timeline } from '@phoolwala/shared/orders.jsx';
import { money, fmtTime, fmtDateTime, fmtDay, qtyLabel, km, VEHICLES } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

const TABS = [
  { value: 'new', label: 'New', match: (o) => o.status === 'placed' },
  { value: 'preparing', label: 'Preparing', match: (o) => o.status === 'accepted' },
  { value: 'ready', label: 'Packed', match: (o) => o.status === 'ready' },
  { value: 'out', label: 'Picked up', match: (o) => o.status === 'picked_up' },
];

export default function Orders({ onChange }) {
  const { user, refresh } = useSession();
  const [tab, setTab] = useState('new');
  const [run] = useAction();
  const active = useData(() => api.get('/shop/orders?tab=active'), [], { pollMs: 5000 });
  const history = useData(() => (tab === 'history' ? api.get('/shop/orders?tab=history') : Promise.resolve(null)), [tab]);
  const [reject, setReject] = useState(null);
  const [detail, setDetail] = useState(null);
  const seen = useRef(null);

  // Chime when a new order arrives
  useEffect(() => {
    const ids = (active.data || []).filter((o) => o.status === 'placed').map((o) => o.id);
    if (seen.current && ids.some((id) => !seen.current.has(id))) { chime(); setTab('new'); }
    if (active.data) seen.current = new Set(ids);
    onChange?.();
  }, [active.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn, msg) => { await run(fn, msg); active.reload(); };
  const list = active.data || [];
  const counts = Object.fromEntries(TABS.map((t) => [t.value, list.filter(t.match).length]));

  return (
    <div className="stack">
      <div className={`open-bar ${user.is_open ? 'on' : ''}`}>
        <div style={{ fontSize: '1.8rem' }}>{user.is_open ? '🟢' : '🔴'}</div>
        <div className="grow">
          <b>{user.is_open ? (user.accepting ? 'Open — taking orders' : 'Open, but outside your hours') : 'Closed — not taking orders'}</b>
          <div className="small muted">Hours {user.opens_at?.slice(0, 5)} – {user.closes_at?.slice(0, 5)} · prep {user.prep_minutes} min</div>
        </div>
        <Switch checked={user.is_open} onChange={(v) => run(() => api.post('/shop/me/open', { is_open: v }), v ? 'Shop is open' : 'Shop is closed').then(refresh)} />
      </div>

      <Segmented value={tab} onChange={setTab} options={[...TABS.map((t) => ({ ...t, count: counts[t.value] })), { value: 'history', label: 'History' }]} />

      {tab !== 'history' ? (
        <Async state={active}>
          {() => {
            const rows = list.filter(TABS.find((t) => t.value === tab).match);
            if (!rows.length) {
              return <div className="card"><Empty icon={tab === 'new' ? '🔔' : '🌸'} title={tab === 'new' ? 'No new orders right now' : 'Nothing here'}>
                {tab === 'new' ? (user.is_open ? 'Keep this screen open. You will hear a sound when an order comes.' : 'Switch your shop to Open to start receiving orders.') : null}
              </Empty></div>;
            }
            return <div className="stack">{rows.map((o) => <OrderCard key={o.id} o={o} onOpen={() => setDetail(o.id)}
              onAccept={() => act(() => api.post(`/shop/orders/${o.id}/accept`), 'Order accepted — finding a delivery partner')}
              onReject={() => setReject(o)}
              onReady={() => act(() => api.post(`/shop/orders/${o.id}/ready`), 'Marked as packed')} />)}</div>;
          }}
        </Async>
      ) : (
        <Async state={history}>
          {(rows) => rows?.length ? (
            <div className="card pad-0">
              {rows.map((o) => (
                <button key={o.id} className="list-item" onClick={() => setDetail(o.id)}>
                  <div className="grow">
                    <div className="row between"><b>{o.order_no}</b><OrderStatus status={o.status} /></div>
                    <div className="muted small ellipsis">{fmtDateTime(o.placed_at)} · {o.item_names}</div>
                  </div>
                  <div className="right"><div className="strong">{money(o.shop_earning)}</div><div className="tiny muted">you earn</div></div>
                </button>
              ))}
            </div>
          ) : <div className="card"><Empty icon="📜" title="No past orders yet" /></div>}
        </Async>
      )}

      <ReasonDialog open={!!reject} title={`Reject ${reject?.order_no}?`} confirmText="Reject order" onClose={() => setReject(null)}
        presets={['Item not available today', 'Flowers not fresh', 'Shop closing now', 'Too many orders right now']}
        onConfirm={(reason) => act(() => api.post(`/shop/orders/${reject.id}/reject`, { reason }), 'Order rejected')} />
      <OrderDetail id={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

function OrderCard({ o, onAccept, onReject, onReady, onOpen }) {
  const now = useNow(1000);
  const [busy, setBusy] = useState(false);
  const wait = Math.floor((now - new Date(o.placed_at).getTime()) / 1000);
  const go = (fn) => async () => { setBusy(true); try { await fn(); } catch { /* toast shown */ } finally { setBusy(false); } };
  return (
    <div className={`order-card ${o.status === 'placed' ? 'new' : ''}`}>
      <div className="oc-head">
        <div className="grow">
          <div className="row"><b>{o.order_no}</b><OrderStatus status={o.status} /></div>
          <div className="small muted">{fmtTime(o.placed_at)} · for {o.customer_name} · {km(o.distance_km)} away</div>
          {o.source === 'price_request' && <div className="small strong" style={{ color: 'var(--violet-700)' }}>🪔 Pooja order · deliver on {fmtDay(o.scheduled_for)}, {o.scheduled_slot} · price agreed by phone</div>}
        </div>
        {o.status === 'placed' && <div className="timer num" title="Waiting time">{Math.floor(wait / 60)}:{String(wait % 60).padStart(2, '0')}</div>}
      </div>
      <div className="oc-body">
        <div className="strong">{o.item_names}</div>
        <div className="row between small">
          <span className="muted">{o.item_count} item{o.item_count > 1 ? 's' : ''} · order value {money(o.items_total)}</span>
          <span><span className="muted">You earn </span><b>{money(o.shop_earning, { exact: true })}</b></span>
        </div>
        {o.status !== 'placed' && (
          <div className="small">
            {o.agent_name ? <Badge tone="blue">🛵 {o.agent_name} is coming</Badge> : o.dispatch_status === 'no_agent' ? <Badge tone="red">No rider free yet — city team notified</Badge> : <Badge tone="gold">Finding a delivery partner…</Badge>}
          </div>
        )}
      </div>
      <div className="oc-foot">
        <Button variant="secondary" size="sm" onClick={onOpen}>Details</Button>
        <div className="grow" />
        {o.status === 'placed' && <><Button variant="danger secondary" size="sm" onClick={onReject}>Reject</Button><Button size="sm" loading={busy} onClick={go(onAccept)}><Icon name="check" size={16} /> Accept</Button></>}
        {o.status === 'accepted' && <Button size="sm" loading={busy} onClick={go(onReady)}><Icon name="box" size={16} /> Packed & ready</Button>}
        {o.status === 'ready' && <span className="small muted">Hand over to the rider when they arrive</span>}
      </div>
    </div>
  );
}

function OrderDetail({ id, onClose }) {
  const o = useData(() => (id ? api.get(`/shop/orders/${id}`) : Promise.resolve(null)), [id]);
  return (
    <Modal open={!!id} title={o.data ? `Order ${o.data.order_no}` : 'Order'} onClose={onClose}>
      <Async state={o}>
        {(d) => d && (
          <div className="stack">
            <div className="row between"><OrderStatus status={d.status} lg /><span className="muted small">{fmtDateTime(d.placed_at)}</span></div>
            <div className="card flat" style={{ background: 'var(--fill)' }}>
              <div className="label">Pack these items</div>
              <div className="stack mt-s" style={{ gap: '.4rem' }}>
                {d.items.map((i, k) => <div key={i.product_id ?? `x${k}`} className="row between"><span><b>{qtyLabel(i.quantity, i.unit_label, i.unit_grams)}</b> {i.product_name}</span><span className="num">{money(i.line_total)}</span></div>)}
              </div>
            </div>
            {d.source === 'price_request' && <div className="alert warn"><span>🪔</span><div><b>Pooja order — deliver on {fmtDay(d.scheduled_for)}, {d.scheduled_slot}.</b> The city team agreed this price with you by phone. Pack it fresh for that day; the city team sends the rider.</div></div>}
            {d.customer_note && <div className="alert"><span>📝</span><div><b>Customer note:</b> {d.customer_note}</div></div>}
            <div className="bill">
              <div className="line"><span>Order value</span><span>{money(d.items_total)}</span></div>
              <div className="line"><span className="muted">Platform commission ({Number(d.commission_pct)}%)</span><span>− {money(d.commission_amount, { exact: true })}</span></div>
              <div className="line total"><span>You earn</span><span>{money(d.shop_earning, { exact: true })}</span></div>
            </div>
            {d.agent_name && (
              <div className="row card flat"><Avatar name={d.agent_name} /><div className="grow"><b>{d.agent_name}</b><div className="small muted">{VEHICLES[d.agent_vehicle]} {d.agent_vehicle_number}</div></div>
                <a className="btn icon secondary" href={`tel:${d.agent_phone}`} aria-label="Call rider"><Icon name="phone" /></a></div>
            )}
            {d.cancel_reason && <div className="alert error"><span>✕</span><div>{d.cancel_reason}</div></div>}
            <details><summary className="small strong" style={{ cursor: 'pointer' }}>Timeline</summary><div className="mt-s"><Timeline events={d.events} /></div></details>
          </div>
        )}
      </Async>
    </Modal>
  );
}
