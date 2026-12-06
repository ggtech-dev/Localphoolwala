import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAdmin, useAlerts, useLoad, Loading, ErrorMsg, useAction } from '../core.jsx';
import { inr, dayLabel, qtyText, STATUS_TEXT } from '../format.js';
import { orderMaps } from './Orders.jsx';

// One person prepares and delivers: every open order, soonest first, with one big "next step" button.
const NEXT = { placed: 'accepted', accepted: 'preparing', preparing: 'out_for_delivery', out_for_delivery: 'delivered' };
const NEXT_LABEL = { accepted: '✓ Accept order', preparing: '🌸 Start preparing', out_for_delivery: '🛵 Out for delivery', delivered: '✅ Delivered' };
// Inside "Now": quick filters by step
const TABS = [
  ['all', 'All', () => true],
  ['new', 'To accept', (o) => o.status === 'placed'],
  ['prepare', 'To prepare', (o) => o.status === 'accepted' || o.status === 'preparing'],
  ['road', 'On the way', (o) => o.status === 'out_for_delivery'],
];

const dayOf = (o, today) => (o.delivery_date ? String(o.delivery_date).slice(0, 10) : today);

/**
 * Which list an open order belongs to:
 *  'accept' — new, waiting to be accepted (any date: the customer is waiting for a confirmation)
 *  'now'    — due within `hours`, already late, being prepared / on the way, or express
 *  'later'  — accepted, due more than `hours` from now
 */
export function queueBucket(o, nowMs, hours) {
  if (o.status === 'placed') return 'accept';
  if (o.status === 'preparing' || o.status === 'out_for_delivery' || o.delivery_type === 'asap') return 'now';
  const start = o.window_start ? Date.parse(o.window_start)
    : o.delivery_date ? Date.parse(`${String(o.delivery_date).slice(0, 10)}T06:00:00+05:30`) : nowMs;
  return start - nowMs <= hours * 3600 * 1000 ? 'now' : 'later';
}

/** Market list: what to buy for one day — every item of that day's orders not yet being prepared, added up */
function marketList(orders) {
  const map = new Map();
  for (const o of orders) {
    if (o.status !== 'placed' && o.status !== 'accepted') continue;
    for (const it of o.items) {
      const opts = Array.isArray(it.options) && it.options.length ? it.options.map((x) => x.name).join(', ') : '';
      const key = `${it.name}|${opts}|${it.unit}`;
      const cur = map.get(key) || { name: it.name, opts, unit: it.unit, quantity: 0, orders: new Set() };
      cur.quantity += Number(it.quantity) || 0;
      cur.orders.add(o.id);
      map.set(key, cur);
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const due = (o) => Number(o.total) - Number(o.paid || 0);
const isLate = (o) => o.window_end && new Date(o.window_end) < new Date();
const stop = (o) => {
  const m = orderMaps(o);
  const a = o.address || {};
  return m.pinned ? `${a.latitude},${a.longitude}` : [a.line1, a.landmark, a.city, a.pincode].filter(Boolean).join(', ');
};

export function QueuePage() {
  const { version, refreshPending, ring } = useAlerts();
  const { notify } = useAdmin();
  const q = useLoad('/queue');
  const { busy, run } = useAction();
  const [list, setList] = useState('now');
  const [tab, setTab] = useState('all');
  const [skew, setSkew] = useState(0); // server clock − this device's clock
  const [tick, setTick] = useState(0);
  const prev = useRef(null); // id → { bucket, status } at the last check

  // Live: reload when an order arrives or changes, and every minute as a fallback; re-sort every 30 s
  useEffect(() => { if (version) q.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => q.reload(), 60000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 30000); return () => clearInterval(t); }, []);
  useEffect(() => { if (q.data?.now) setSkew(Date.parse(q.data.now) - Date.now()); }, [q.data]);

  const nowMs = Date.now() + skew;
  const hours = q.data?.now_hours || 4;
  const orders = q.data?.orders || [];
  const today = q.data?.today;
  const bucketOf = new Map(orders.map((o) => [o.id, queueBucket(o, nowMs, hours)]));

  // An accepted order whose time has come moves from Later to Now by itself: say so once, with a beep
  useEffect(() => {
    if (!q.data) return;
    const moved = orders.filter((o) => {
      const p = prev.current?.get(o.id);
      return p && p.bucket === 'later' && bucketOf.get(o.id) === 'now' && p.status === o.status;
    });
    if (moved.length) {
      ring();
      notify(moved.length === 1 ? `⏰ ${moved[0].order_number} moved to Now — due ${moved[0].slot_label}` : `⏰ ${moved.length} orders moved to Now`);
    }
    prev.current = new Map(orders.map((o) => [o.id, { bucket: bucketOf.get(o.id), status: o.status }]));
  }, [q.data, tick, skew]); // eslint-disable-line react-hooks/exhaustive-deps

  if (q.loading && !q.data) return <Loading />;
  if (q.error) return <ErrorMsg error={q.error} />;

  const toAccept = orders.filter((o) => bucketOf.get(o.id) === 'accept');
  const nowOrders = orders.filter((o) => bucketOf.get(o.id) === 'now');
  const laterOrders = orders.filter((o) => bucketOf.get(o.id) === 'later');
  const nowAll = [...toAccept, ...nowOrders];
  const filter = TABS.find(([k]) => k === tab)[2];
  const shownAccept = toAccept.filter(filter);
  const shownNow = nowOrders.filter(filter);
  const onRoad = nowOrders.filter((o) => o.status === 'out_for_delivery');

  const advance = async (o) => {
    const next = NEXT[o.status];
    const cash = next === 'delivered' && o.payment_method === 'cod' && due(o) > 0;
    const ok = await run(async () => {
      if (cash) await api(`/orders/${o.id}/payments`, { method: 'POST', body: { kind: 'payment', method: 'cash', amount: due(o), note: 'Collected on delivery' } });
      return api(`/orders/${o.id}/status`, { method: 'POST', body: { status: next } });
    }, cash ? `${o.order_number}: delivered, ${inr(due(o))} cash recorded` : `${o.order_number}: ${STATUS_TEXT[next]}`);
    if (ok) { q.reload(); refreshPending(); }
  };

  // Google Maps route: only Now orders (on the way first; else what is due now) — never tomorrow's addresses
  const routeStops = (onRoad.length ? onRoad : nowOrders).slice(0, 10).map(stop);
  const routeUrl = list === 'now' && routeStops.length
    ? `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(routeStops.at(-1))}`
      + (routeStops.length > 1 ? `&waypoints=${encodeURIComponent(routeStops.slice(0, -1).join('|'))}` : '')
    : null;

  // Later: grouped by day, each day with its market list (all of that day's orders not yet being prepared)
  const laterDays = [...new Set(laterOrders.map((o) => dayOf(o, today)))].sort();
  const card = (o, num, showDay = true) => <QueueCard key={o.id} o={o} num={num} today={today} showDay={showDay} busy={busy} onAdvance={advance} />;

  return (
    <div className="queue-page">
      <div className="page-head">
        <div>
          <h1>🛵 Delivery queue</h1>
          <p className="muted small">
            <strong>Now</strong>: new orders to accept and everything due within {hours} hours · <strong>Later</strong>: the rest, by day.
            Orders move to Now by themselves when their time comes.
          </p>
        </div>
        {routeUrl && (
          <a className="btn btn-primary" href={routeUrl} target="_blank" rel="noreferrer">
            🗺️ Route for {onRoad.length ? `${onRoad.length} on the way` : `${routeStops.length} stops`}
          </a>
        )}
      </div>

      <div className="queue-lists" role="tablist" aria-label="Queue">
        <button role="tab" aria-selected={list === 'now'} className={`queue-list-tab ${list === 'now' ? 'on' : ''}`} onClick={() => setList('now')}>
          <span className="qlt-title">🔥 Now <b>{nowAll.length}</b></span>
          <small>{toAccept.length ? `${toAccept.length} to accept · ` : ''}due within {hours} h</small>
        </button>
        <button role="tab" aria-selected={list === 'later'} className={`queue-list-tab ${list === 'later' ? 'on' : ''}`} onClick={() => setList('later')}>
          <span className="qlt-title">📅 Later <b>{laterOrders.length}</b></span>
          <small>{laterDays.length ? laterDays.map((d) => dayLabel(d, today)).slice(0, 3).join(' · ') : 'nothing later'}</small>
        </button>
      </div>

      {list === 'now' ? (
        <>
          <div className="queue-tabs" role="tablist" aria-label="Step">
            {TABS.map(([k, label, fn]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={`queue-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>
                {label} <b>{nowAll.filter(fn).length}</b>
              </button>
            ))}
          </div>
          {!shownAccept.length && !shownNow.length && (
            <div className="card pad queue-empty">
              <p className="queue-empty-icon">🌼</p>
              <p><strong>{nowAll.length ? 'Nothing in this list.' : 'Nothing due now — all done!'}</strong></p>
              <p className="muted small">{laterOrders.length ? `${laterOrders.length} order${laterOrders.length === 1 ? '' : 's'} waiting in Later.` : 'New orders appear here by themselves, with a sound.'}</p>
            </div>
          )}
          {shownAccept.length > 0 && (
            <>
              <h2 className="queue-section">🔔 To accept <span className="muted small">— the customer is waiting for your confirmation</span></h2>
              <ol className="queue-list">{shownAccept.map((o, i) => card(o, i + 1))}</ol>
            </>
          )}
          {shownNow.length > 0 && (
            <>
              <h2 className="queue-section">🔥 Due now <span className="muted small">— soonest first</span></h2>
              <ol className="queue-list">{shownNow.map((o, i) => card(o, i + 1))}</ol>
            </>
          )}
        </>
      ) : (
        <>
          {!laterOrders.length && (
            <div className="card pad queue-empty">
              <p className="queue-empty-icon">📅</p>
              <p><strong>No later orders.</strong></p>
              <p className="muted small">Accepted orders due more than {hours} hours from now wait here.</p>
            </div>
          )}
          {laterDays.map((d) => {
            const dayOrders = laterOrders.filter((o) => dayOf(o, today) === d);
            const market = marketList(orders.filter((o) => dayOf(o, today) === d));
            return (
              <section key={d} className="later-day">
                <h2 className="queue-section">{dayLabel(d, today)} <span className="muted small">— {dayOrders.length} order{dayOrders.length === 1 ? '' : 's'}</span></h2>
                {market.length > 0 && (
                  <details className="card pad market-list" open={d !== today}>
                    <summary>🛒 Market list for {dayLabel(d, today).toLowerCase() === 'today' ? 'today' : dayLabel(d, today)} <span className="muted small">— {market.length} item{market.length === 1 ? '' : 's'}, all orders of the day added up</span></summary>
                    <table className="table market-table">
                      <thead><tr><th>Item</th><th className="num">Total</th><th className="num">Orders</th></tr></thead>
                      <tbody>
                        {market.map((m) => (
                          <tr key={`${m.name}|${m.opts}|${m.unit}`}>
                            <td><strong>{m.name}</strong>{m.opts && <span className="muted"> · {m.opts}</span>}</td>
                            <td className="num"><strong>{qtyText(m.quantity, m.unit)}</strong></td>
                            <td className="num">{m.orders.size}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                )}
                <ol className="queue-list">{dayOrders.map((o, i) => card(o, i + 1, false))}</ol>
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}

function QueueCard({ o, num, today, showDay, busy, onAdvance }) {
  const a = o.address || {};
  const m = orderMaps(o);
  const next = NEXT[o.status];
  const cashDue = o.payment_method === 'cod' && due(o) > 0;
  const day = dayOf(o, today);
  const advance = onAdvance;
  return (
    <li key={o.id} className={`queue-card status-${o.status} ${isLate(o) ? 'late' : ''}`}>
      <div className="queue-top">
        <span className="queue-num">{num}</span>
        <div className="queue-when">
          <strong>{showDay && day !== today && <span className="queue-daychip">{dayLabel(day, today)}</span>}{o.delivery_type === 'asap' ? '⚡ Express — as soon as possible' : o.slot_label}</strong>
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
    </li>
  );
}
