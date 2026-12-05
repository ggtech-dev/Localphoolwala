import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAlerts, useLoad, Loading, ErrorMsg, useAction } from '../core.jsx';
import { inr, dayLabel, qtyText, STATUS_TEXT } from '../format.js';
import { orderMaps } from './Orders.jsx';

// One person prepares and delivers: every open order, soonest first, with one big "next step" button.
const NEXT = { placed: 'accepted', accepted: 'preparing', preparing: 'out_for_delivery', out_for_delivery: 'delivered' };
const NEXT_LABEL = { accepted: '✓ Accept order', preparing: '🌸 Start preparing', out_for_delivery: '🛵 Out for delivery', delivered: '✅ Delivered' };
const TABS = [
  ['all', 'All', () => true],
  ['new', 'New', (o) => o.status === 'placed'],
  ['prepare', 'To prepare', (o) => o.status === 'accepted' || o.status === 'preparing'],
  ['road', 'On the way', (o) => o.status === 'out_for_delivery'],
];

const due = (o) => Number(o.total) - Number(o.paid || 0);
const isLate = (o) => o.window_end && new Date(o.window_end) < new Date();
const stop = (o) => {
  const m = orderMaps(o);
  const a = o.address || {};
  return m.pinned ? `${a.latitude},${a.longitude}` : [a.line1, a.landmark, a.city, a.pincode].filter(Boolean).join(', ');
};

export function QueuePage() {
  const { version, refreshPending } = useAlerts();
  const q = useLoad('/queue');
  const { busy, run } = useAction();
  const [tab, setTab] = useState('all');

  // Live: reload when an order arrives or changes, and every minute as a fallback
  useEffect(() => { if (version) q.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => q.reload(), 60000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (q.loading && !q.data) return <Loading />;
  if (q.error) return <ErrorMsg error={q.error} />;
  const { orders, today } = q.data;
  const shown = orders.filter(TABS.find(([k]) => k === tab)[2]);
  const onRoad = orders.filter((o) => o.status === 'out_for_delivery');

  const advance = async (o) => {
    const next = NEXT[o.status];
    const cash = next === 'delivered' && o.payment_method === 'cod' && due(o) > 0;
    const ok = await run(async () => {
      if (cash) await api(`/orders/${o.id}/payments`, { method: 'POST', body: { kind: 'payment', method: 'cash', amount: due(o), note: 'Collected on delivery' } });
      return api(`/orders/${o.id}/status`, { method: 'POST', body: { status: next } });
    }, cash ? `${o.order_number}: delivered, ${inr(due(o))} cash recorded` : `${o.order_number}: ${STATUS_TEXT[next]}`);
    if (ok) { q.reload(); refreshPending(); }
  };

  // Google Maps route through every order that is out for delivery (max 10 stops), in queue order
  const routeStops = (onRoad.length ? onRoad : shown).slice(0, 10).map(stop);
  const routeUrl = routeStops.length
    ? `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(routeStops.at(-1))}`
      + (routeStops.length > 1 ? `&waypoints=${encodeURIComponent(routeStops.slice(0, -1).join('|'))}` : '')
    : null;

  let lastDay = null;
  return (
    <div className="queue-page">
      <div className="page-head">
        <div>
          <h1>🛵 Delivery queue</h1>
          <p className="muted small">Every open order, soonest first. Updates live when a new order comes in.</p>
        </div>
        {routeUrl && (
          <a className="btn btn-primary" href={routeUrl} target="_blank" rel="noreferrer">
            🗺️ Route for {onRoad.length ? `${onRoad.length} on the way` : `${routeStops.length} stops`}
          </a>
        )}
      </div>

      <div className="queue-tabs" role="tablist">
        {TABS.map(([k, label, fn]) => {
          const n = orders.filter(fn).length;
          return (
            <button key={k} role="tab" aria-selected={tab === k} className={`queue-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>
              {label} <b>{n}</b>
            </button>
          );
        })}
      </div>

      {!shown.length && (
        <div className="card pad queue-empty">
          <p className="queue-empty-icon">🌼</p>
          <p><strong>{orders.length ? 'Nothing in this list.' : 'No open orders — all done!'}</strong></p>
          <p className="muted small">New orders appear here by themselves, with a sound.</p>
        </div>
      )}

      <ol className="queue-list">
        {shown.map((o, i) => {
          const a = o.address || {};
          const m = orderMaps(o);
          const next = NEXT[o.status];
          const cashDue = o.payment_method === 'cod' && due(o) > 0;
          const day = o.delivery_date ? String(o.delivery_date).slice(0, 10) : today;
          const header = day !== lastDay ? (lastDay = day, <li className="queue-day" key={`d-${day}`}>{dayLabel(day, today)}</li>) : null;
          return [
            header,
            <li key={o.id} className={`queue-card status-${o.status} ${isLate(o) ? 'late' : ''}`}>
              <div className="queue-top">
                <span className="queue-num">{i + 1}</span>
                <div className="queue-when">
                  <strong>{o.delivery_type === 'asap' ? '⚡ Express — as soon as possible' : o.slot_label}</strong>
                  <span className="queue-ordno">{o.order_number}</span>
                  {isLate(o) && <span className="queue-late">Late</span>}
                </div>
                <span className={`status status-${o.status}`}>{STATUS_TEXT[o.status]}</span>
              </div>

              <div className="queue-body">
                <div className="queue-who">
                  <strong>{a.contact_name}</strong>{o.gift ? <span className="queue-gift"> 🎁 gift</span> : null}{o.source === 'price_request' ? <span className="queue-gift"> 🪔 pooja (agreed price)</span> : null}
                  <div className="queue-addr">
                    {a.line1}{a.line2 ? `, ${a.line2}` : ''}
                    {a.landmark ? <><br />📍 {a.landmark}</> : null}
                    <br /><span className="muted">{a.area_name || a.city} {a.pincode}</span>
                    {m.pinned && <span className="queue-pin"> · GPS pin ✓</span>}
                  </div>
                </div>
                <ul className="queue-items">
                  {o.items.map((it, k) => (
                    <li key={k}>
                      <strong>{it.name}</strong> × {qtyText(it.quantity, it.unit)}
                      {Array.isArray(it.options) && it.options.length ? <span className="muted"> · {it.options.map((x) => x.name).join(', ')}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>

              {o.customer_note && <p className="queue-note">📝 {o.customer_note}</p>}
              {o.gift?.message && <p className="queue-note">💌 Card: “{o.gift.message}”{o.gift.hide_price ? ' · no prices in the parcel' : ''}</p>}

              <div className="queue-money">
                {cashDue
                  ? <span className="queue-collect">💵 Collect <strong>{inr(due(o))}</strong>{o.gift?.hide_price ? ' — from the sender, not the recipient' : ' cash'}</span>
                  : <span className="queue-paid">✓ Paid {inr(o.total)}</span>}
              </div>

              <div className="queue-actions">
                <a className="btn btn-ghost" href={`tel:${a.contact_phone}`}>📞 Call</a>
                <a className="btn btn-ghost" href={m.navigate} target="_blank" rel="noreferrer">🧭 Navigate</a>
                <a className="btn btn-ghost" href={`https://wa.me/91${String(a.contact_phone || '').replace(/\D/g, '').slice(-10)}`} target="_blank" rel="noreferrer">💬 WhatsApp</a>
                <Link className="btn btn-ghost" to={`/orders/${o.id}`}>Details</Link>
                {next && (
                  <button className="btn btn-primary queue-next" disabled={busy} onClick={() => advance(o)}>
                    {next === 'delivered' && cashDue ? `✅ Delivered + ${inr(due(o))} cash received` : NEXT_LABEL[next]}
                  </button>
                )}
              </div>
            </li>,
          ];
        })}
      </ol>
    </div>
  );
}
