import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAlerts, useLoad, Loading, ErrorMsg, useAction, Modal } from '../core.jsx';
import { inr, fmtDate, fmtDateTime, qtyText, STATUS_TEXT, PAYMENT_TEXT } from '../format.js';
import { Stars, REVIEW_TAGS } from './Reviews.jsx';

const STATUS_OPTIONS = [['open', 'All open'], ['placed', 'New'], ['accepted', 'Order received'], ['preparing', 'Order preparing'], ['out_for_delivery', 'Out for delivery'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled'], ['rejected', 'Rejected'], ['', 'All']];
const NEXT = { placed: 'accepted', accepted: 'preparing', preparing: 'out_for_delivery', out_for_delivery: 'delivered' };
// One button per step: the customer's tracking page shows each step as soon as it is clicked
const NEXT_LABEL = { accepted: '✓ Order received', preparing: '🌸 Order preparing', out_for_delivery: '🚚 Out for delivery', delivered: '✅ Delivered' };

export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const { version } = useAlerts();
  const status = params.get('status') ?? 'open';
  const date = params.get('date') || '';
  const department = params.get('department') || '';
  const q = params.get('q') || '';
  const [search, setSearch] = useState(q);
  const qs = new URLSearchParams({ ...(status ? { status } : {}), ...(date ? { date } : {}), ...(department ? { department } : {}), ...(q ? { q } : {}) }).toString();
  const list = useLoad(`/orders?${qs}`);
  useEffect(() => { if (version) list.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    if (k === 'status' && v === '') p.set('status', '');
    setParams(p);
  };

  return (
    <div>
      <div className="page-head"><h1>Orders</h1></div>
      <div className="toolbar">
        <select value={status} onChange={(e) => set('status', e.target.value)} aria-label="Status">
          {STATUS_OPTIONS.map(([v, l]) => <option key={l} value={v}>{l}</option>)}
        </select>
        <input type="date" value={date} onChange={(e) => set('date', e.target.value)} aria-label="Delivery date" title="Delivery date" />
        <select value={department} onChange={(e) => set('department', e.target.value)} aria-label="Department">
          <option value="">Flowers & fruits</option>
          <option value="flowers">Has flowers</option>
          <option value="fruits">Has fruits</option>
        </select>
        <form onSubmit={(e) => { e.preventDefault(); set('q', search.trim()); }}>
          <input type="search" placeholder="Order no., phone, name" value={search} onChange={(e) => setSearch(e.target.value)} />
        </form>
      </div>
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorMsg error={list.error} /> : (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th>Order</th><th>Customer</th><th>Delivery</th><th>Status</th><th>Payment</th><th className="num">Total</th></tr></thead>
            <tbody>
              {list.data.orders.map((o) => (
                <tr key={o.id} className={!o.acknowledged_at && o.status === 'placed' ? 'row-new' : ''}>
                  <td>
                    <Link to={`/orders/${o.id}`}><strong>{o.order_number}</strong></Link>
                    <div className="small muted">{fmtDateTime(o.created_at)}</div>
                    <div className="tags">{o.has_flowers && <span className="tag tag-flowers">Flowers</span>}{o.has_fruits && <span className="tag tag-fruits">Fruits</span>}{o.is_gift && <span className="tag">🎁 Gift</span>}</div>
                  </td>
                  <td>{o.contact_name || o.customer_name}<div className="small muted">{o.customer_phone} · {o.area_name}</div></td>
                  <td>{o.delivery_type === 'asap' ? '⚡ Express' : fmtDate(o.delivery_date)}<div className="small muted">{o.slot_label}</div></td>
                  <td><span className={`status status-${o.status}`}>{STATUS_TEXT[o.status]}</span></td>
                  <td className="small">{o.payment_method.toUpperCase()}<div className={`pay-${o.payment_status}`}>{PAYMENT_TEXT[o.payment_status]}</div></td>
                  <td className="num">{inr(o.total)}</td>
                </tr>
              ))}
              {!list.data.orders.length && <tr><td colSpan={6} className="muted center">No orders match these filters.</td></tr>}
            </tbody>
          </table>
          {list.data.total > 50 && <p className="small muted pad">Showing 50 of {list.data.total}. Narrow the filters to see more.</p>}
        </div>
      )}
    </div>
  );
}

export function OrderDetailPage() {
  const { id } = useParams();
  const { version, refreshPending } = useAlerts();
  const o = useLoad(`/orders/${id}`);
  const { busy, run } = useAction();
  const [modal, setModal] = useState(null);
  const [note, setNote] = useState('');
  useEffect(() => { if (version) o.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  if (o.loading && !o.data) return <Loading />;
  if (o.error) return <ErrorMsg error={o.error} />;
  const order = o.data;
  const ended = ['delivered', 'cancelled', 'rejected'].includes(order.status);
  const next = NEXT[order.status];

  const update = async (fn, msg) => {
    const r = await run(fn, msg);
    if (r) { o.setData((cur) => ({ ...cur, ...r })); refreshPending(); }
    return r;
  };
  const setStatus = (status, reason) => update(() => api(`/orders/${order.id}/status`, { method: 'POST', body: { status, note: reason || undefined } }), `Status: ${STATUS_TEXT[status]}`);

  const paid = order.payments.filter((p) => p.kind === 'payment').reduce((s, p) => s + Number(p.amount), 0);
  const refunded = order.payments.filter((p) => p.kind === 'refund').reduce((s, p) => s + Number(p.amount), 0);

  return (
    <div className="order-page">
      <div className="page-head">
        <div>
          <Link to="/orders" className="small">← Orders</Link>
          <h1>{order.order_number} <span className={`status status-${order.status}`}>{STATUS_TEXT[order.status]}</span></h1>
          <p className="muted small">Placed {fmtDateTime(order.created_at)}{order.source === 'quotation' ? ' · from event quotation' : ''}</p>
        </div>
        <div className="row-gap">
          {!order.acknowledged_at && order.status === 'placed' && <button className="btn btn-ghost" disabled={busy} onClick={() => update(async () => { await api(`/orders/${order.id}/acknowledge`, { method: 'POST' }); return api(`/orders/${order.id}`); }, 'Acknowledged')}>Acknowledge</button>}
          {next && <button className="btn btn-primary" disabled={busy} onClick={() => setStatus(next)}>{NEXT_LABEL[next]}</button>}
          {order.status === 'placed' && <button className="btn btn-danger-ghost" disabled={busy} onClick={() => setModal({ type: 'reject' })}>Reject</button>}
          {!ended && order.status !== 'placed' && <button className="btn btn-danger-ghost" disabled={busy} onClick={() => setModal({ type: 'cancel' })}>Cancel</button>}
          <button className="btn btn-ghost" onClick={() => window.print()}>🖨️ Delivery slip</button>
        </div>
      </div>

      <div className="two-col">
        <section className="card pad">
          <h2>Items</h2>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Item</th><th>Qty</th><th className="num">Price</th><th className="num">Total</th><th /></tr></thead>
            <tbody>
              {order.items.map((i) => {
                const cands = order.substitute_candidates.filter((c) => c.product_id === i.product_id);
                return (
                  <tr key={i.id}>
                    <td>
                      <strong>{i.product_name}</strong> <span className={`tag tag-${i.department}`}>{i.department === 'fruits' ? 'Fruit' : 'Flower'}</span>
                      {i.options?.length > 0 && <div className="small muted">{i.options.map((x) => `${x.group}: ${x.name}`).join(' · ')}</div>}
                      {i.substitution && (
                        <div className={`small sub-${i.substitution.status}`}>
                          Substitute → {i.substitution.name}: <strong>{i.substitution.status === 'proposed' ? 'waiting for customer' : i.substitution.status}</strong>
                        </div>
                      )}
                    </td>
                    <td>{qtyText(i.quantity, i.unit)}</td>
                    <td className="num">{inr(i.unit_price)}</td>
                    <td className="num">{inr(i.line_total)}</td>
                    <td>{!ended && <button className="btn btn-xs btn-ghost" onClick={() => setModal({ type: 'sub', item: i, cands })}>Substitute</button>}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr><td colSpan={3}>Item total</td><td className="num">{inr(order.subtotal)}</td><td /></tr>
              {Number(order.discount_total) > 0 && <tr><td colSpan={3}>Discount{order.source === 'price_request' ? ' (agreed price)' : ''}</td><td className="num">−{inr(order.discount_total)}</td><td /></tr>}
              <tr><td colSpan={3}>{order.source === 'web' || !order.source ? 'Delivery' : 'Delivery & decoration'}{order.first_order_offer ? ' — FREE, first order offer 🎉' : ''}</td><td className="num">{inr(order.delivery_fee)}</td><td /></tr>
              <tr><th colSpan={3}>Total</th><th className="num">{inr(order.total)}</th><td /></tr>
            </tfoot>
          </table></div>
          <p className="small">If unavailable: <strong>{order.substitution_preference === 'similar' ? 'similar substitute allowed' : 'ask customer first'}</strong></p>
          {order.customer_note && <div className="alert alert-info"><strong>Customer note:</strong> {order.customer_note}</div>}
        </section>

        <section className="stack">
          {order.review && (
            <div className="card pad review-card">
              <div className="row-between"><h2>Customer review</h2><Stars n={order.review.rating} big /></div>
              {order.review.tags?.length > 0 && <div className="tag-cloud">{order.review.tags.map((t) => <span key={t} className="rv-tag">{REVIEW_TAGS[t] || t}</span>)}</div>}
              {order.review.comment && <blockquote className="review-text">💬 {order.review.comment}</blockquote>}
              {order.review.suggestion && <blockquote className="review-text review-suggest"><strong>💡 Suggestion:</strong> {order.review.suggestion}</blockquote>}
              <Link to="/reviews" className="small">All reviews →</Link>
            </div>
          )}
          <div className="card pad">
            <h2>Delivery</h2>
            <p><strong>{order.delivery_type === 'asap' ? '⚡ Express' : fmtDate(order.delivery_date)}</strong> · {order.slot_label}</p>
            {order.window_end && <p className="small muted">Window {fmtDateTime(order.window_start)} – {fmtDateTime(order.window_end)}</p>}
            <p>
              {order.address.contact_name} · <a href={`tel:${order.address.contact_phone}`}>{order.address.contact_phone}</a><br />
              {order.address.line1}{order.address.line2 ? `, ${order.address.line2}` : ''}<br />
              {order.address.landmark && <>{order.address.landmark}<br /></>}
              {order.address.city} {order.address.pincode} · <em>{order.address.area_name}</em>
            </p>
            <MapLinks order={order} />
            <p className="small">Customer: {order.customer_name || '—'} · <a href={`tel:${order.customer_phone}`}>{order.customer_phone}</a>{' '}
              <a href={`https://wa.me/91${order.customer_phone}`} target="_blank" rel="noreferrer">WhatsApp</a></p>
            {order.gift && (
              <div className="gift">
                <strong>🎁 Gift</strong> for {order.gift.recipient_name} ({order.gift.recipient_phone}){order.gift.sender_name ? ` from ${order.gift.sender_name}` : ''}
                {order.gift.message && <blockquote lang={order.gift.card_language}>“{order.gift.message}”</blockquote>}
                <div className="small">Card: <strong>{order.gift.card_language === 'te' ? 'Telugu' : 'English'}</strong>{order.gift.hide_price && <> · <strong className="danger">Do not include prices</strong></>}</div>
              </div>
            )}
          </div>

          <div className="card pad">
            <h2>Payment</h2>
            <p>{order.payment_method === 'cod' ? 'Cash on delivery' : 'UPI (manual)'} · <strong className={`pay-${order.payment_status}`}>{PAYMENT_TEXT[order.payment_status]}</strong></p>
            {order.payment_reference && <p className="small">Customer UTR / reference: <strong className="mono">{order.payment_reference}</strong></p>}
            <p className="small muted">Received {inr(paid)}{refunded ? ` · refunded ${inr(refunded)}` : ''}</p>
            {order.payments.length > 0 && (
              <ul className="plain small">{order.payments.map((p) => <li key={p.id}>{p.kind === 'refund' ? '↩︎ Refund' : '✓ Payment'} {inr(p.amount)} · {p.method}{p.reference ? ` · ${p.reference}` : ''} · {fmtDateTime(p.created_at)}</li>)}</ul>
            )}
            <div className="row-gap">
              {!['paid', 'refunded', 'refund_pending'].includes(order.payment_status) && !['cancelled', 'rejected'].includes(order.status) && (
                <button className="btn btn-sm btn-primary" onClick={() => setModal({ type: 'payment', kind: 'payment', amount: (Number(order.total) - paid).toFixed(2) })}>Record payment</button>
              )}
              {paid - refunded > 0 && <button className="btn btn-sm btn-ghost" onClick={() => setModal({ type: 'payment', kind: 'refund', amount: (paid - refunded).toFixed(2) })}>Record refund</button>}
              {order.payment_status === 'awaiting_verification' && <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => update(() => api(`/orders/${order.id}/payment-status`, { method: 'POST', body: { payment_status: 'failed' } }), 'Marked as not received')}>Not received</button>}
            </div>
          </div>

          <div className="card pad">
            <h2>Timeline</h2>
            <ol className="timeline">
              {order.history.map((h) => (
                <li key={h.id}><strong>{h.label}</strong> <small className="muted">{fmtDateTime(h.created_at)} · {h.admin_name || h.actor}</small>{h.note && <div className="small">{h.note}</div>}</li>
              ))}
            </ol>
            <label className="field"><span>Internal note (not shown to customer)</span>
              <textarea rows={2} defaultValue={order.admin_note || ''} onChange={(e) => setNote(e.target.value)} />
            </label>
            <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => update(() => api(`/orders/${order.id}`, { method: 'PATCH', body: { admin_note: note } }), 'Note saved')}>Save note</button>
          </div>
        </section>
      </div>

      <PrintSlip order={order} />

      {modal?.type === 'reject' || modal?.type === 'cancel' ? (
        <ReasonModal title={modal.type === 'reject' ? 'Reject order' : 'Cancel order'} onClose={() => setModal(null)}
          onSubmit={async (reason) => { if (await setStatus(modal.type === 'reject' ? 'rejected' : 'cancelled', reason)) setModal(null); }} busy={busy}
          hint={order.payment_status === 'paid' ? 'This order is paid — it will be marked Refund Pending.' : 'Stock will be returned automatically.'} />
      ) : null}
      {modal?.type === 'payment' && (
        <PaymentModal modal={modal} order={order} busy={busy} onClose={() => setModal(null)}
          onSubmit={async (body) => { if (await update(() => api(`/orders/${order.id}/payments`, { method: 'POST', body }), body.kind === 'refund' ? 'Refund recorded' : 'Payment recorded')) setModal(null); }} />
      )}
      {modal?.type === 'sub' && (
        <SubstituteModal item={modal.item} cands={modal.cands} order={order} busy={busy} onClose={() => setModal(null)}
          onSubmit={async (body) => { if (await update(() => api(`/orders/${order.id}/items/${modal.item.id}/substitution`, { method: 'POST', body }), 'Substitute sent to customer')) setModal(null); }} />
      )}
    </div>
  );
}

function ReasonModal({ title, onClose, onSubmit, busy, hint }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title={title} onClose={onClose}>
      <p className="small muted">{hint}</p>
      <label className="field"><span>Reason (shown to the customer)</span><textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Flowers not available for this date" autoFocus /></label>
      <div className="modal-actions"><button className="btn btn-ghost" onClick={onClose}>Back</button><button className="btn btn-danger" disabled={busy || reason.trim().length < 3} onClick={() => onSubmit(reason.trim())}>{title}</button></div>
    </Modal>
  );
}

function PaymentModal({ modal, order, onClose, onSubmit, busy }) {
  const [f, setF] = useState({ amount: modal.amount, method: order.payment_method, reference: order.payment_reference || '', note: '' });
  return (
    <Modal title={modal.kind === 'refund' ? 'Record refund' : 'Record payment received'} onClose={onClose}>
      <div className="form-grid">
        <label className="field"><span>Amount (₹)</span><input type="number" step="0.01" min="0" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
        <label className="field"><span>Method</span><select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}><option value="cod">Cash</option><option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="card">Card</option></select></label>
        <label className="field span-2"><span>Reference / UTR</span><input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></label>
        <label className="field span-2"><span>Note</span><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      </div>
      <div className="modal-actions"><button className="btn btn-ghost" onClick={onClose}>Back</button><button className="btn btn-primary" disabled={busy || !(Number(f.amount) > 0)} onClick={() => onSubmit({ kind: modal.kind, ...f, amount: Number(f.amount), reference: f.reference || undefined, note: f.note || undefined })}>Save</button></div>
    </Modal>
  );
}

function SubstituteModal({ item, cands, order, onClose, onSubmit, busy }) {
  const [f, setF] = useState({ product_id: cands[0]?.id || '', name: cands[0]?.name || '', note: '' });
  return (
    <Modal title={`Substitute for ${item.product_name}`} onClose={onClose}>
      <p className="small">{order.substitution_preference === 'similar'
        ? 'Customer allowed similar substitutes — this will be applied and the customer informed.'
        : 'Customer asked to be contacted first — they must approve this substitute in their order page. Also call them if urgent.'}</p>
      {cands.length > 0 && (
        <label className="field"><span>Suggested substitutes</span>
          <select value={f.product_id} onChange={(e) => { const c = cands.find((x) => String(x.id) === e.target.value); setF({ ...f, product_id: c?.id || '', name: c?.name || f.name }); }}>
            {cands.map((c) => <option key={c.id} value={c.id}>{c.name} ({inr(c.price)})</option>)}
            <option value="">Other (type below)</option>
          </select>
        </label>
      )}
      <label className="field"><span>Substitute item</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Pink roses instead of red" /></label>
      <label className="field"><span>Note to customer</span><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Same value, no extra charge" /></label>
      <div className="modal-actions"><button className="btn btn-ghost" onClick={onClose}>Back</button><button className="btn btn-primary" disabled={busy || f.name.trim().length < 2} onClick={() => onSubmit({ product_id: f.product_id || null, name: f.name.trim(), note: f.note || undefined })}>Send</button></div>
    </Modal>
  );
}

/** Google Maps links: the customer's exact pin when shared, otherwise the typed address */
export function orderMaps(order) {
  const a = order.address || {};
  const lat = a.latitude != null && a.latitude !== '' ? Number(a.latitude) : null;
  const lng = a.longitude != null && a.longitude !== '' ? Number(a.longitude) : null;
  const pinned = Number.isFinite(lat) && Number.isFinite(lng);
  const text = [a.line1, a.line2, a.landmark, a.city, a.pincode].filter(Boolean).join(', ');
  const dest = encodeURIComponent(pinned ? `${lat},${lng}` : text);
  return {
    pinned,
    accuracy: a.location_accuracy_m,
    navigate: `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`,
    view: `https://www.google.com/maps/search/?api=1&query=${dest}`,
  };
}

function MapLinks({ order }) {
  const m = orderMaps(order);
  const a = order.address;
  const forDriver = [
    `Delivery ${order.order_number}`,
    `${a.contact_name} · ${a.contact_phone}`,
    [a.line1, a.line2, a.landmark, a.city, a.pincode].filter(Boolean).join(', '),
    `Map: ${m.view}`,
  ].join('\n');
  return (
    <div className={`map-links ${m.pinned ? 'pinned' : ''}`}>
      <p className="small">
        {m.pinned
          ? <><strong>📍 Customer shared exact location</strong>{m.accuracy ? <span className="muted"> (±{m.accuracy} m)</span> : null}</>
          : <span className="muted">No GPS pin shared — the map uses the typed address.</span>}
      </p>
      <div className="row-actions">
        <a className="btn btn-primary btn-sm" href={m.navigate} target="_blank" rel="noreferrer">🧭 Navigate</a>
        <a className="btn btn-ghost btn-sm" href={m.view} target="_blank" rel="noreferrer">Open map</a>
        <a className="btn btn-ghost btn-sm" href={`https://wa.me/?text=${encodeURIComponent(forDriver)}`} target="_blank" rel="noreferrer">Send to delivery person</a>
      </div>
    </div>
  );
}

/** Printable delivery slip — hides prices for gifts when requested */
function PrintSlip({ order }) {
  const hide = order.gift?.hide_price;
  return (
    <div className="print-only slip">
      <h2>Delivery slip · {order.order_number}</h2>
      <p><strong>{order.delivery_type === 'asap' ? 'EXPRESS' : fmtDate(order.delivery_date)}</strong> · {order.slot_label}</p>
      <p><strong>Deliver to:</strong> {order.address.contact_name}, {order.address.contact_phone}<br />{order.address.line1}{order.address.line2 ? `, ${order.address.line2}` : ''}, {order.address.landmark} {order.address.city} {order.address.pincode}
        {orderMaps(order).pinned && <><br />Map: {orderMaps(order).view}</>}</p>
      <table className="table">
        <thead><tr><th>Item</th><th>Qty</th>{!hide && <th className="num">Total</th>}</tr></thead>
        <tbody>{order.items.map((i) => <tr key={i.id}><td>{i.substitution?.status === 'approved' ? `${i.substitution.name} (for ${i.product_name})` : i.product_name}{i.options?.length ? ` — ${i.options.map((x) => x.name).join(', ')}` : ''}</td><td>{qtyText(i.quantity, i.unit)}</td>{!hide && <td className="num">{inr(i.line_total)}</td>}</tr>)}</tbody>
      </table>
      {!hide && <p><strong>Total: {inr(order.total)}</strong> · {order.payment_method === 'cod' && order.payment_status !== 'paid' ? `COLLECT ${inr(order.total)}` : PAYMENT_TEXT[order.payment_status]}</p>}
      {hide && order.payment_method === 'cod' && order.payment_status !== 'paid' && <p><em>Collect payment from the sender, not the recipient.</em></p>}
      {order.gift?.message && <div className="slip-card" lang={order.gift.card_language}><p>“{order.gift.message}”</p>{order.gift.sender_name && <p>— {order.gift.sender_name}</p>}</div>}
    </div>
  );
}
