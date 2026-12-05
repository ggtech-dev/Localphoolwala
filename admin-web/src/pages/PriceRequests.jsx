// Admin → Price requests: customers send a pooja / event list, the shop sends a price, they bargain (max 2 counter-offers),
// the shop can lock a FINAL price, and when someone accepts the order is placed automatically (cash on delivery).
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAdmin, useAlerts, useLoad, Loading, ErrorMsg, useAction, Modal } from '../core.jsx';
import { inr, fmtDate, fmtDateTime, qtyText } from '../format.js';
import { orderMaps } from './Orders.jsx';

const TABS = [
  ['turn', '🔔 Your turn'],
  ['waiting', '⏳ Waiting for customer'],
  ['done', '✅ Agreed (ordered)'],
  ['closed', '✖ Closed'],
  ['all', 'All'],
];
const STATUS = {
  new: ['New list — send a price', 'pr-new'],
  countered: ['Customer offered a price', 'pr-countered'],
  quoted: ['Price sent — waiting', 'pr-quoted'],
  accepted: ['Agreed · order placed', 'pr-accepted'],
  cancelled: ['Cancelled by customer', 'pr-closed'],
  declined: ['Declined by shop', 'pr-closed'],
  expired: ['Expired', 'pr-closed'],
};
const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------
export function PriceRequestsPage() {
  const { version } = useAlerts();
  const { can } = useAdmin();
  const [tab, setTab] = useState('turn');
  const list = useLoad(`/price-requests?status=${tab}`, [tab]);
  useEffect(() => { if (version) list.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => list.reload(), 30000); return () => clearInterval(t); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = list.data?.counts || {};

  return (
    <div className="pr-page">
      <div className="page-head">
        <h1>🪔 Price requests</h1>
        {can('manager') && <Link className="btn btn-light" to="/pooja-lists">📝 Pooja lists</Link>}
      </div>
      <p className="muted small">Customers send their pooja / event list from <strong>God's Seasonal Flowers</strong> and <strong>Events</strong>. You send a price → they may offer less (2 times) → send your <strong>FINAL 🔒</strong> price → when they accept, the order is placed and appears in the Delivery queue.</p>
      <div className="queue-tabs pr-tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`queue-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>
            {label}{counts[k] ? <b>{counts[k]}</b> : null}
          </button>
        ))}
      </div>
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorMsg error={list.error} /> : (
        <div className="pr-list">
          {!list.data.requests.length && (
            <div className="queue-empty card pad"><div className="queue-empty-icon">🪔</div>
              <p className="muted">{tab === 'turn' ? 'Nothing waiting for you. New lists and customer offers appear here with a sound.' : 'Nothing here.'}</p>
            </div>
          )}
          {list.data.requests.map((r) => {
            const [label, tone] = STATUS[r.status] || [r.status, ''];
            const unseen = !r.seen_by_shop_at && (r.status === 'new' || r.status === 'countered');
            return (
              <Link key={r.id} to={`/price-requests/${r.id}`} className={`card pr-row ${unseen ? 'pr-unseen' : ''}`}>
                <span className="pr-icon" aria-hidden="true">{r.icon || '📝'}</span>
                <span className="pr-main">
                  <strong>{r.title}</strong> <span className="muted small">{r.request_number}</span>
                  <span className="small">{r.customer_name} · {r.customer_phone} · {r.area_name || ''}</span>
                  <span className="small muted">📅 {fmtDate(r.pooja_date, { weekday: 'short', day: 'numeric', month: 'short' })} · {r.slot_label} · {r.item_count} items</span>
                </span>
                <span className="pr-side">
                  <span className={`pr-status ${tone}`}>{label}</span>
                  {r.status === 'countered' && <span className="pr-amt">Offer <b>{inr(r.customer_amount)}</b> <s className="muted">{inr(r.current_amount)}</s></span>}
                  {r.status === 'quoted' && <span className="pr-amt">{r.is_final ? '🔒 Final ' : 'Sent '}<b>{inr(r.current_amount)}</b></span>}
                  {r.status === 'accepted' && <span className="pr-amt"><b>{inr(r.current_amount)}</b> · {r.order_number}</span>}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// One request: the customer's list, the price builder and the talk
// ---------------------------------------------------------------------------
export function PriceRequestDetailPage() {
  const { id } = useParams();
  const { version } = useAlerts();
  const { can } = useAdmin();
  const req = useLoad(`/price-requests/${id}`, [id]);
  const { busy, run } = useAction();
  const [declining, setDeclining] = useState(false);
  const r = req.data;

  useEffect(() => { if (version) req.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (r && !r.seen_by_shop_at && (r.status === 'new' || r.status === 'countered')) api(`/price-requests/${id}/seen`, { method: 'POST' }).catch(() => {});
  }, [r?.id, r?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (req.loading && !r) return <Loading />;
  if (req.error) return <ErrorMsg error={req.error} />;
  const [label, tone] = STATUS[r.status] || [r.status, ''];
  const open = ['new', 'countered', 'quoted'].includes(r.status);
  const yourTurn = r.status === 'new' || r.status === 'countered';
  const maps = orderMaps(r);
  const a = r.address || {};
  const done = (data) => { if (data) req.setData((old) => ({ ...data, catalogue: old.catalogue })); };

  return (
    <div className="pr-detail">
      <div className="page-head">
        <div>
          <Link to="/price-requests" className="small">← Price requests</Link>
          <h1>{r.icon || '📝'} {r.title} <span className="muted small">{r.request_number}</span></h1>
        </div>
        <span className={`pr-status ${tone}`}>{label}</span>
      </div>

      {r.status === 'countered' && (
        <div className="pr-offer-banner">
          <div>
            <strong>{r.customer_name} offers {inr(r.customer_amount)}</strong> for your price of {inr(r.current_amount)}
            <div className="small">{r.counter_count >= 2 ? 'This was their last offer — your next price is automatically FINAL 🔒' : `They can offer ${2 - r.counter_count} more time${2 - r.counter_count === 1 ? '' : 's'}.`}</div>
          </div>
          {can('manager') && (
            <button className="btn btn-primary" disabled={busy}
              onClick={async () => done(await run(() => api(`/price-requests/${r.id}/accept-counter`, { method: 'POST' }), `Accepted ${inr(r.customer_amount)} — order placed`))}>
              ✓ Accept {inr(r.customer_amount)} &amp; place order
            </button>
          )}
        </div>
      )}
      {r.status === 'accepted' && (
        <div className="alert alert-success">✅ Agreed at <strong>{inr(r.current_amount)}</strong>. Order {r.order_id ? <Link to={`/orders/${r.order_id}`}>{r.order_number}</Link> : r.order_number} is in the Delivery queue (cash on delivery).</div>
      )}
      {r.status === 'quoted' && (
        <div className="alert alert-info">⏳ You sent {r.is_final ? <strong>FINAL 🔒 {inr(r.current_amount)}</strong> : <strong>{inr(r.current_amount)}</strong>}. Waiting for the customer{r.expires_at ? ` — valid till ${fmtDateTime(r.expires_at)}` : ''}.</div>
      )}
      {r.close_reason && !open && r.status !== 'accepted' && <div className="alert alert-error">{label}: {r.close_reason}</div>}

      <div className="two-col pr-cols">
        <div className="stack">
          <section className="card pad">
            <h2>Customer</h2>
            <p><strong>{r.customer_name}</strong> · <a href={`tel:${r.customer_phone}`}>{r.customer_phone}</a></p>
            <p className="small">📅 <strong>{fmtDate(r.pooja_date, { weekday: 'long', day: 'numeric', month: 'long' })}</strong> · {r.slot_label}</p>
            <p className="small">📍 {[a.line1, a.landmark, a.area_name || a.city, a.pincode].filter(Boolean).join(', ')}{a.contact_name ? ` · ${a.contact_name} ${a.contact_phone || ''}` : ''}</p>
            <div className="row-gap">
              <a className="btn btn-sm btn-light" href={`tel:${a.contact_phone || r.customer_phone}`}>📞 Call</a>
              <a className="btn btn-sm btn-light" href={`https://wa.me/91${String(a.contact_phone || r.customer_phone).replace(/\D/g, '').slice(-10)}`} target="_blank" rel="noreferrer">💬 WhatsApp</a>
              <a className="btn btn-sm btn-light" href={maps.navigate} target="_blank" rel="noreferrer">🧭 Navigate{maps.pinned ? ' (exact)' : ''}</a>
            </div>
            {r.customer_note && <p className="pr-note">📝 {r.customer_note}</p>}
          </section>

          <section className="card pad">
            <h2>Their list <span className="muted small">({r.items.length + r.extras.length} items)</span></h2>
            <ul className="pr-items">
              {r.items.map((i) => {
                const c = r.catalogue?.[i.product_id];
                const short = c?.track_stock && c.remaining != null && Number(c.remaining) < Number(i.quantity);
                return (
                  <li key={i.product_id}>
                    <span>{i.name}</span>
                    <b>{qtyText(i.quantity, i.unit)}</b>
                    <span className={`small ${short ? 'danger' : 'muted'}`}>{c ? `${inr(c.price)}/${c.unit}` : ''}{c?.track_stock ? ` · ${short ? '⚠ only ' : ''}${Number(c.remaining)} left` : ''}</span>
                  </li>
                );
              })}
              {r.extras.map((x, k) => <li key={`x${k}`} className="pr-extra"><span>✍️ {x.name}</span><b>{x.quantity || ''}</b><span className="small muted">written</span></li>)}
            </ul>
          </section>

          <section className="card pad">
            <h2>Talk</h2>
            <Talk r={r} />
          </section>
        </div>

        <div className="stack">
          {(yourTurn || (r.status === 'quoted' && !r.is_final)) && can('manager') && (
            <QuoteBuilder r={r} yourTurn={yourTurn} busy={busy}
              onSend={async (body, msg) => done(await run(() => api(`/price-requests/${r.id}/quote`, { method: 'POST', body }), msg))} />
          )}
          {open && can('manager') && (
            <button className="btn btn-danger-ghost btn-sm" onClick={() => setDeclining(true)}>✖ Decline this request</button>
          )}
          {open && !can('manager') && <div className="alert alert-info">Only a manager can send prices.</div>}
        </div>
      </div>

      {declining && <DeclineModal busy={busy} onClose={() => setDeclining(false)}
        onDecline={async (reason) => { const d = await run(() => api(`/price-requests/${r.id}/decline`, { method: 'POST', body: { reason } }), 'Declined — the customer was told'); if (d) { done(d); setDeclining(false); } }} />}
    </div>
  );
}

function Talk({ r }) {
  if (!r.offers.length) return <p className="muted small">No prices yet. Send the first price →</p>;
  return (
    <ol className="pr-talk">
      {r.offers.map((o) => (
        <li key={o.id} className={o.side === 'shop' ? 'shop' : 'cust'}>
          <div className="pr-bubble">
            <span className="small muted">{o.side === 'shop' ? `🏪 Shop${o.admin_name ? ` (${o.admin_name})` : ''}` : `🙋 ${r.customer_name}`} · {fmtDateTime(o.created_at)}</span>
            <strong>{o.is_final ? '🔒 FINAL ' : ''}{inr(o.amount)}</strong>
            {Number(o.discount) > 0 && <span className="small muted">items {inr(Number(o.amount) + Number(o.discount))} − discount {inr(o.discount)}</span>}
            {o.message && <span>“{o.message}”</span>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Price every line (catalogue prices filled in), add charges, then send a price or a FINAL price */
function QuoteBuilder({ r, yourTurn, busy, onSend }) {
  const lastShop = [...r.offers].reverse().find((o) => o.side === 'shop');
  const initial = () => {
    if (lastShop?.lines?.length) return lastShop.lines.map((l) => ({ ...l, unit_price: String(l.unit_price), quantity: String(l.quantity) }));
    return [
      ...r.items.map((i) => ({ product_id: i.product_id, name: i.name, quantity: String(i.quantity), unit: i.unit, unit_price: String(Number(r.catalogue?.[i.product_id]?.price ?? '')) })),
      ...r.extras.map((x) => ({ product_id: null, name: `${x.name}${x.quantity ? ` (${x.quantity})` : ''}`, quantity: '1', unit: 'set', unit_price: '' })),
    ];
  };
  const [lines, setLines] = useState(initial);
  const [extra, setExtra] = useState(lastShop ? String(Number(lastShop.extra_charge)) : '0');
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const set = (i, k) => (e) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: e.target.value } : l)));

  const full = useMemo(() => round2(lines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.unit_price || 0), 0) + Number(extra || 0)), [lines, extra]);
  const price = amount === '' ? full : Number(amount);
  const autoFinal = r.counter_count >= 2;
  const unpriced = lines.filter((l) => l.unit_price === '' || Number.isNaN(Number(l.unit_price))).length;
  let problem = null;
  if (!lines.length) problem = 'Add at least one line';
  else if (unpriced) problem = `Put a price on ${unpriced} line${unpriced > 1 ? 's' : ''} (0 if free)`;
  else if (lines.some((l) => !(Number(l.quantity) > 0) || !l.name.trim())) problem = 'Every line needs a name and an amount';
  else if (!(price > 0)) problem = 'The price must be more than ₹0';
  else if (price > full) problem = `Your price cannot be more than the total ${inr(full)}`;
  else if (r.status === 'countered' && price <= Number(r.customer_amount)) problem = `The customer offered ${inr(r.customer_amount)} — use "Accept" instead, or send more than that`;

  const body = (final) => ({
    lines: lines.map((l) => ({ product_id: l.product_id || null, name: l.name.trim(), quantity: Number(l.quantity), unit: l.unit || 'set', unit_price: Number(l.unit_price) })),
    extra_charge: Number(extra || 0),
    amount: amount === '' ? undefined : Number(amount),
    final,
    message: message.trim() || undefined,
  });

  return (
    <section className="card pad pr-builder">
      <h2>{yourTurn ? (r.status === 'countered' ? 'Send a new price' : 'Send your price') : 'Change your price'}</h2>
      {!yourTurn && <p className="small muted">The customer has your price. You can still send a better one.</p>}
      <div className="table-wrap">
        <table className="table pr-lines">
          <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">₹ / unit</th><th className="num">Amount</th><th /></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className={l.unit_price === '' ? 'row-new' : ''}>
                <td><input className="pr-in-name" value={l.name} onChange={set(i, 'name')} aria-label="Item" maxLength={120} /><div className="small muted">{l.unit}</div></td>
                <td className="num"><input className="pr-in-num" inputMode="decimal" value={l.quantity} onChange={set(i, 'quantity')} aria-label={`Quantity of ${l.name}`} /></td>
                <td className="num"><input className="pr-in-num" inputMode="decimal" value={l.unit_price} onChange={set(i, 'unit_price')} aria-label={`Price of ${l.name}`} placeholder="₹" /></td>
                <td className="num nowrap">{inr(round2(Number(l.quantity || 0) * Number(l.unit_price || 0)))}</td>
                <td><button className="icon-btn" aria-label={`Remove ${l.name}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="btn btn-sm btn-ghost" onClick={() => setLines((ls) => [...ls, { product_id: null, name: '', quantity: '1', unit: 'set', unit_price: '' }])}>+ Add a line (decoration, labour …)</button>
      <div className="form-grid pr-sum">
        <label className="field"><span>Delivery / decoration charge ₹</span><input inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} /></label>
        <div className="field"><span>Items total</span><strong className="pr-full">{inr(full)}</strong></div>
        <label className="field span-2"><span>Your price to the customer ₹ <small className="muted">(leave empty = {inr(full)}; lower = discount)</small></span>
          <input className="pr-price" inputMode="decimal" value={amount} placeholder={String(full)} onChange={(e) => setAmount(e.target.value)} />
        </label>
        {price < full && price > 0 && <p className="small muted span-2">Discount {inr(round2(full - price))} shown to the customer.</p>}
        <label className="field span-2"><span>Message (optional)</span><input value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. Fresh lotus from Karimnagar, decoration included" /></label>
      </div>
      {r.status === 'countered' && <p className="small">Customer offered <strong>{inr(r.customer_amount)}</strong>.</p>}
      {problem && <p className="small danger">⚠ {problem}</p>}
      <div className="pr-send">
        {!autoFinal && (
          <button className="btn btn-primary" disabled={busy || !!problem} onClick={() => onSend(body(false), `Price ${inr(price)} sent`)}>
            📨 Send {inr(price)}
          </button>
        )}
        <button className="btn pr-final" disabled={busy || !!problem}
          onClick={() => (autoFinal || window.confirm(`Send ${inr(price)} as your FINAL price? The customer can then only accept or cancel — no more bargaining.`)) && onSend(body(true), `FINAL price ${inr(price)} sent 🔒`)}>
          🔒 Send as FINAL {inr(price)}
        </button>
      </div>
      <p className="small muted">{autoFinal ? 'The customer used both offers, so this price is final.' : 'FINAL = no more bargaining: the customer can only accept (order placed) or cancel.'} The price is valid for 48 hours.</p>
    </section>
  );
}

function DeclineModal({ busy, onClose, onDecline }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title="Decline this request" onClose={onClose}>
      <label className="field"><span>Tell the customer why *</span>
        <textarea rows={3} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Lotus not available on that day / we are closed for the festival" autoFocus />
      </label>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
        <button className="btn btn-danger" disabled={busy || reason.trim().length < 3} onClick={() => onDecline(reason.trim())}>Decline</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Ready-made pooja lists (Ayyappa Padi Pooja, Satyanarayana Vratham …)
// ---------------------------------------------------------------------------
const PLACES = [['god-seasonal-flowers', "God's Seasonal Flowers page"], ['', 'Events page only']];

export function PoojaListsPage() {
  const lists = useLoad('/pooja-lists');
  const { busy, run } = useAction();
  const [editing, setEditing] = useState(null); // template or {} for new
  const navigate = useNavigate();
  if (lists.loading && !lists.data) return <Loading />;
  if (lists.error) return <ErrorMsg error={lists.error} />;
  const save = async (t, body) => {
    const ok = await run(() => api(t.id ? `/pooja-lists/${t.id}` : '/pooja-lists', { method: t.id ? 'PUT' : 'POST', body }), 'Pooja list saved');
    if (ok) { setEditing(null); lists.reload(); }
  };
  const toBody = (t, patch = {}) => ({
    name: t.name, name_te: t.name_te, description: t.description, icon: t.icon, category_slug: t.category_slug,
    items: (t.products || []).map((p) => ({ product_id: p.product_id, quantity: Number(p.quantity) })),
    min_notice_hours: t.min_notice_hours, sort_order: t.sort_order, is_active: t.is_active, ...patch,
  });
  return (
    <div>
      <div className="page-head">
        <div><button className="link small" onClick={() => navigate('/price-requests')}>← Price requests</button><h1>📝 Pooja lists</h1></div>
        <button className="btn btn-primary" onClick={() => setEditing({})}>+ New pooja list</button>
      </div>
      <p className="muted small">Ready-made lists the customer starts from. They change the amounts, add items and send it to you for a price.</p>
      <div className="pr-list">
        {lists.data.map((t) => (
          <div key={t.id} className={`card pr-row ${t.is_active ? '' : 'row-muted'}`}>
            <span className="pr-icon" aria-hidden="true">{t.icon}</span>
            <span className="pr-main">
              <strong>{t.name}</strong> <span className="muted small">{t.name_te}</span>
              <span className="small muted">{t.products.length} items · {t.min_notice_hours} h notice · {t.category_slug ? "God's Seasonal Flowers + Events" : 'Events page'}</span>
            </span>
            <span className="pr-side row-gap">
              <label className="toggle small"><input type="checkbox" checked={t.is_active} disabled={busy}
                onChange={async (e) => { if (await run(() => api(`/pooja-lists/${t.id}`, { method: 'PUT', body: toBody(t, { is_active: e.target.checked }) }), e.target.checked ? 'Shown to customers' : 'Hidden from customers')) lists.reload(); }} /> Show to customers</label>
              <button className="btn btn-sm btn-light" onClick={() => setEditing(t)}>Edit</button>
            </span>
          </div>
        ))}
      </div>
      {editing && <TemplateForm t={editing} busy={busy} onClose={() => setEditing(null)} onSave={(body) => save(editing, body)}
        onDelete={editing.id ? async () => { if (window.confirm(`Delete "${editing.name}"?`) && await run(() => api(`/pooja-lists/${editing.id}`, { method: 'DELETE' }), 'Deleted')) { setEditing(null); lists.reload(); } } : null} />}
    </div>
  );
}

function TemplateForm({ t, busy, onClose, onSave, onDelete }) {
  const [f, setF] = useState({
    name: t.name || '', name_te: t.name_te || '', description: t.description || '', icon: t.icon || '🪔',
    category_slug: t.id ? (t.category_slug || '') : 'god-seasonal-flowers', min_notice_hours: t.min_notice_hours ?? 24, sort_order: t.sort_order ?? 0, is_active: t.is_active ?? true,
  });
  const [items, setItems] = useState((t.products || []).map((p) => ({ product_id: p.product_id, name: p.name, unit: p.unit, quantity: String(Number(p.quantity)) })));
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return undefined; }
    const ctl = new AbortController();
    const tm = setTimeout(() => fetch(`/api/products?q=${encodeURIComponent(q.trim())}&limit=8`, { signal: ctl.signal }).then((res) => res.json()).then((d) => setFound(d.products || [])).catch(() => {}), 250);
    return () => { clearTimeout(tm); ctl.abort(); };
  }, [q]);
  const setK = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const submit = () => onSave({ ...f, items: items.filter((i) => Number(i.quantity) > 0).map((i) => ({ product_id: i.product_id, quantity: Number(i.quantity) })) });
  return (
    <Modal title={t.id ? `Edit ${t.name}` : 'New pooja list'} onClose={onClose} wide>
      <div className="form-grid">
        <label className="field"><span>Name *</span><input value={f.name} onChange={setK('name')} maxLength={80} placeholder="e.g. Bathukamma" /></label>
        <label className="field"><span>Name in Telugu</span><input value={f.name_te} onChange={setK('name_te')} maxLength={80} /></label>
        <label className="field span-2"><span>Description</span><textarea rows={2} value={f.description} onChange={setK('description')} maxLength={500} /></label>
        <label className="field"><span>Icon (emoji)</span><input value={f.icon} onChange={setK('icon')} maxLength={8} /></label>
        <label className="field"><span>Shown on</span>
          <select value={f.category_slug} onChange={setK('category_slug')}>{PLACES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label className="field"><span>Notice hours</span><input type="number" min={0} max={720} value={f.min_notice_hours} onChange={setK('min_notice_hours')} /></label>
        <label className="field"><span>Order (smaller first)</span><input type="number" value={f.sort_order} onChange={setK('sort_order')} /></label>
        <label className="toggle"><input type="checkbox" checked={f.is_active} onChange={setK('is_active')} /> Show to customers</label>
      </div>
      <h3>Items <span className="muted small">({items.length})</span></h3>
      <ul className="pr-items pr-edit-items">
        {items.map((i, k) => (
          <li key={i.product_id}>
            <span>{i.name}</span>
            <span className="row-gap"><input className="pr-in-num" inputMode="decimal" value={i.quantity} aria-label={`Quantity of ${i.name}`}
              onChange={(e) => setItems((xs) => xs.map((x, j) => (j === k ? { ...x, quantity: e.target.value } : x)))} /> <span className="small muted">{i.unit}</span></span>
            <button className="icon-btn" aria-label={`Remove ${i.name}`} onClick={() => setItems((xs) => xs.filter((_, j) => j !== k))}>✕</button>
          </li>
        ))}
      </ul>
      <label className="field"><span>Add a flower or fruit</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name, e.g. lotus" /></label>
      {found.length > 0 && (
        <div className="row-gap pr-found">
          {found.map((p) => (
            <button key={p.id} className="btn btn-xs btn-light" disabled={items.some((i) => i.product_id === p.id)}
              onClick={() => { setItems((xs) => [...xs, { product_id: p.id, name: p.name, unit: p.unit, quantity: String(Number(p.min_qty) || 1) }]); setQ(''); }}>+ {p.name}</button>
          ))}
        </div>
      )}
      <div className="modal-actions">
        {onDelete && <button className="btn btn-danger-ghost" onClick={onDelete} disabled={busy}>Delete</button>}
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
        <button className="btn btn-primary" disabled={busy || f.name.trim().length < 3 || !items.length} onClick={submit}>Save</button>
      </div>
    </Modal>
  );
}
