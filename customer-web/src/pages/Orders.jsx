import { useEffect, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../store.jsx';
import { useFetch, Spinner, ErrorBox, Empty, ProductImage, useReorder, WaGlyph } from '../components.jsx';
import { inr, fmtDate, fmtDateTime, qtyText, STATUS_TEXT, PAYMENT_TEXT } from '../format.js';
import { PriceRequestList } from './PoojaPrice.jsx';

const FLOW = ['placed', 'accepted', 'preparing', 'out_for_delivery', 'delivered'];

const GOOD_TAGS = ['fresh', 'on_time', 'good_packing', 'polite', 'good_price'];
const BAD_TAGS = ['late', 'not_fresh', 'wrong_item', 'poor_packing', 'too_costly'];

/** After delivery: stars, quick tags, comment and an optional suggestion. Can be changed for a few days. */
function ReviewBox({ order, onSaved }) {
  const { notify, t } = useApp();
  const rv = order.review;
  const [editing, setEditing] = useState(!rv);
  const [rating, setRating] = useState(rv?.rating || 0);
  const [tags, setTags] = useState(rv?.tags || []);
  const [comment, setComment] = useState(rv?.comment || '');
  const [suggestion, setSuggestion] = useState(rv?.suggestion || '');
  const [busy, setBusy] = useState(false);
  const [thanks, setThanks] = useState(false);
  // "⭐ Rate" in My orders opens this page at the review box
  useEffect(() => {
    if (window.location.hash === '#review') setTimeout(() => document.getElementById('review')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  }, []);

  if (!rv && !order.can_review) return null;
  const toggle = (tag) => setTags((cur) => (cur.includes(tag) ? cur.filter((x) => x !== tag) : [...cur, tag]));
  const submit = async (e) => {
    e.preventDefault();
    if (!rating) { notify(t('rv_need_stars'), 'error'); return; }
    setBusy(true);
    try {
      const shown = rating >= 4 ? GOOD_TAGS : rating <= 2 ? BAD_TAGS : [...GOOD_TAGS, ...BAD_TAGS];
      onSaved(await api(`/me/orders/${order.id}/review`, { method: 'POST', body: { rating, tags: tags.filter((x) => shown.includes(x)), comment, suggestion } }));
      setEditing(false);
      setThanks(true);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!editing && rv) {
    return (
      <section className="card pad review-box done">
        <div className="row-between">
          <strong>{thanks ? t('rv_thanks') : t('rv_yours')}</strong>
          {order.can_review && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>✏️ {t('rv_edit')}</button>}
        </div>
        <div className="rv-stars-show" aria-label={`${rv.rating} / 5`}>{'★'.repeat(rv.rating)}<span className="off">{'★'.repeat(5 - rv.rating)}</span> <small>{t('rv_stars')[rv.rating]}</small></div>
        {rv.tags?.length > 0 && <div className="rv-chips">{rv.tags.map((x) => <span key={x} className={`rv-chip on${BAD_TAGS.includes(x) ? ' bad' : ''}`}>{t(`rv_tag_${x}`)}</span>)}</div>}
        {rv.comment && <p className="small rv-quote">“{rv.comment}”</p>}
        {rv.suggestion && <p className="small rv-quote">💡 {rv.suggestion}</p>}
      </section>
    );
  }

  const chips = rating >= 4 ? GOOD_TAGS : rating <= 2 ? BAD_TAGS : [...GOOD_TAGS, ...BAD_TAGS];
  return (
    <form className="card pad review-box" onSubmit={submit}>
      <h2 className="h3">⭐ {t('rv_title')}</h2>
      <p className="muted small">{t('rv_sub')}</p>
      <div className="rv-stars" role="radiogroup" aria-label={t('rv_title')}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} – ${t('rv_stars')[n]}`}
            className={n <= rating ? 'on' : ''} onClick={() => setRating(n)}>★</button>
        ))}
      </div>
      <p className={`rv-word${rating && rating <= 2 ? ' bad' : ''}`}>{rating ? t('rv_stars')[rating] : t('rv_tap')}</p>
      {rating > 0 && (
        <>
          <p className="rv-label">{rating >= 4 ? t('rv_good') : rating <= 2 ? t('rv_bad') : `${t('rv_good')} / ${t('rv_bad')}`}</p>
          <div className="rv-chips">
            {chips.map((x) => (
              <button key={x} type="button" className={`rv-chip${tags.includes(x) ? ' on' : ''}${BAD_TAGS.includes(x) ? ' bad' : ''}`} aria-pressed={tags.includes(x)} onClick={() => toggle(x)}>{t(`rv_tag_${x}`)}</button>
            ))}
          </div>
          <label className="rv-label" htmlFor="rv-comment">{t('rv_comment')}</label>
          <textarea id="rv-comment" rows={2} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('rv_comment_ph')} />
          <label className="rv-label" htmlFor="rv-suggest">💡 {t('rv_suggest')}</label>
          <textarea id="rv-suggest" rows={2} maxLength={1000} value={suggestion} onChange={(e) => setSuggestion(e.target.value)} placeholder={t('rv_suggest_ph')} />
          <button className="btn btn-primary btn-block" disabled={busy}>{rv ? t('rv_update') : t('rv_submit')}</button>
        </>
      )}
    </form>
  );
}

export function OrdersPage() {
  const { customer, authReady, t } = useApp();
  const orders = useFetch(customer ? '/me/orders' : null, [customer?.id]);
  const { reorder, busy } = useReorder();
  if (authReady && !customer) return <Navigate to="/login?next=/orders" replace />;

  return (
    <div className="container page">
      <h1>{t('orders')}</h1>
      <PriceRequestList />
      {orders.error ? <ErrorBox message={orders.error} onRetry={orders.reload} /> : (orders.loading || !orders.data) ? <Spinner /> : !orders.data.length ? (
        <Empty icon="📦" title="No orders yet"><Link to="/" className="btn btn-primary">Start shopping</Link></Empty>
      ) : (
        <div className="stack">
          {orders.data.map((o) => (
            <div key={o.id} className="card order-row">
              <Link to={`/orders/${o.id}`} className="order-row-main">
                <div className="order-row-top">
                  <strong>{o.order_number}</strong>
                  <span className={`status status-${o.status}`}>{STATUS_TEXT[o.status]}</span>
                </div>
                <p className="small">{o.items?.map((i) => i.name).join(', ')}</p>
                <p className="muted small">
                  {o.is_gift ? '🎁 Gift · ' : ''}Delivery {fmtDate(o.delivery_date)} · {o.slot_label} · <strong>{inr(o.total)}</strong>
                </p>
              </Link>
              {o.status === 'delivered' && (o.review_rating
                ? <span className="rated-chip" aria-label={`${o.review_rating} / 5`}>{'★'.repeat(o.review_rating)}</span>
                : <Link to={`/orders/${o.id}#review`} className="btn btn-sm rate-btn">⭐ {t('rv_rate')}</Link>)}
              {(o.source === 'web' || !o.source) && <button className="btn btn-outline btn-sm reorder-btn" onClick={() => reorder(o.id)} disabled={busy === o.id}>🔁 {t('reorder')}</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function OrderDetailPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { customer, authReady, config, notify, t } = useApp();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [upiRef, setUpiRef] = useState('');
  const { reorder, busy: reorderBusy } = useReorder();

  useEffect(() => {
    if (!customer) return undefined;
    let alive = true;
    let lastStatus = null;
    const load = () => api(`/me/orders/${id}`).then((o) => {
      if (!alive) return;
      // Tell the customer as soon as the shop moves the order on (Order Received → Preparing → Out for Delivery)
      if (lastStatus && o.status !== lastStatus) notify(`Order update: ${STATUS_TEXT[o.status] || o.status}`);
      lastStatus = o.status;
      setOrder(o);
    }).catch((e) => alive && setError(e.message));
    load();
    const iv = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 10000); // live status updates
    const onVisible = () => document.visibilityState === 'visible' && load(); // refresh when the app is opened again
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; clearInterval(iv); document.removeEventListener('visibilitychange', onVisible); };
  }, [id, customer]); // eslint-disable-line react-hooks/exhaustive-deps

  if (authReady && !customer) return <Navigate to={`/login?next=/orders/${id}`} replace />;
  if (error) return <div className="container page"><ErrorBox message={error} /></div>;
  if (!order) return <div className="container page"><Spinner /></div>;

  const act = async (fn, msg) => {
    setBusy(true);
    try {
      setOrder(await fn());
      if (msg) notify(msg);
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => {
    if (!window.confirm('Cancel this order?')) return;
    act(() => api(`/me/orders/${order.id}/cancel`, { method: 'POST', body: { reason: 'Cancelled by customer' } }), 'Order cancelled');
  };
  const sendRef = (e) => {
    e.preventDefault();
    act(() => api(`/me/orders/${order.id}/payment-reference`, { method: 'POST', body: { reference: upiRef } }), 'Payment reference sent');
  };
  const decide = (item, decision) => act(() => api(`/me/orders/${order.id}/items/${item.id}/substitution`, { method: 'POST', body: { decision } }), decision === 'approved' ? 'Substitute approved' : 'Substitute declined');

  const ended = ['cancelled', 'rejected'].includes(order.status);
  const reached = (s) => order.history.find((h) => h.status === s);
  const extraEvents = order.history.filter((h) => !FLOW.includes(h.status));
  const store = config?.store;
  const upi = config?.payment_methods.find((m) => m.code === 'upi');
  const pendingSubs = order.items.filter((i) => i.substitution?.status === 'proposed');

  return (
    <div className="container page order-detail">
      {params.get('placed') && (
        <div className="alert alert-success big-success">
          <span className="big-emoji" aria-hidden="true">🌸</span>
          <div><strong>Thank you! Your order is placed.</strong><br />We will confirm it shortly. You can follow every step here.</div>
        </div>
      )}
      <div className="page-head row-between">
        <div>
          <h1>Order {order.order_number}</h1>
          <p className="muted">Placed {fmtDateTime(order.created_at)}</p>
        </div>
        <span className={`status status-${order.status} status-lg`}>{STATUS_TEXT[order.status]}</span>
      </div>

      <div id="review"><ReviewBox order={order} onSaved={setOrder} /></div>

      {pendingSubs.map((item) => (
        <div key={item.id} className="alert alert-warn">
          <div>
            <strong>{item.product_name}</strong> is unavailable. We suggest <strong>{item.substitution.name}</strong>
            {item.substitution.note ? ` — ${item.substitution.note}` : ''}. Is that OK?
          </div>
          <div className="row-gap">
            <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => decide(item, 'approved')}>Yes, substitute</button>
            <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => decide(item, 'declined')}>No, contact me</button>
          </div>
        </div>
      ))}

      <div className="order-grid">
        <section className="card pad">
          <h2 className="h3">Tracking</h2>
          <ol className="timeline">
            {FLOW.map((s) => {
              const h = reached(s);
              if (ended && !h) return null;
              return (
                <li key={s} className={h ? 'done' : ''}>
                  <span className="dot" aria-hidden="true">{h ? '✓' : ''}</span>
                  <div><strong>{STATUS_TEXT[s]}</strong>{h && <time>{fmtDateTime(h.created_at)}</time>}{h?.note && s !== 'placed' && <p className="small muted">{h.note}</p>}</div>
                </li>
              );
            })}
            {ended && (
              <li className="done cancelled">
                <span className="dot" aria-hidden="true">✕</span>
                <div><strong>{STATUS_TEXT[order.status]}</strong><time>{fmtDateTime(reached(order.status)?.created_at)}</time>{order.cancel_reason && <p className="small muted">{order.cancel_reason}</p>}</div>
              </li>
            )}
            {extraEvents.map((h) => (
              <li key={h.id} className="done event">
                <span className="dot" aria-hidden="true">•</span>
                <div><strong>{h.label}</strong><time>{fmtDateTime(h.created_at)}</time>{h.note && <p className="small muted">{h.note}</p>}</div>
              </li>
            ))}
          </ol>
          {order.status === 'out_for_delivery' && <p className="ok-text">🚚 Your order is on the way!</p>}
        </section>

        <section className="card pad">
          <h2 className="h3">Delivery</h2>
          <p><strong>{fmtDate(order.delivery_date)}</strong> · {order.slot_label}</p>
          {order.delivery_type === 'asap' && order.window_end && !ended && order.status !== 'delivered' && <p className="muted small">Estimated by {fmtDateTime(order.window_end)}</p>}
          <p className="small">{order.address.contact_name} · {order.address.contact_phone}<br />{order.address.line1}{order.address.line2 ? `, ${order.address.line2}` : ''}<br />{order.address.landmark ? `${order.address.landmark}, ` : ''}{order.address.city} {order.address.pincode}{order.address.latitude != null ? <><br /><span className="ok-text">📍 Exact location shared with the shop</span></> : null}</p>
          {order.gift && (
            <div className="gift-card">
              <strong>🎁 Gift for {order.gift.recipient_name}</strong>
              {order.gift.message && <blockquote lang={order.gift.card_language}>“{order.gift.message}”{order.gift.sender_name ? ` — ${order.gift.sender_name}` : ''}</blockquote>}
              <small className="muted">Card in {order.gift.card_language === 'te' ? 'Telugu' : 'English'}{order.gift.hide_price ? ' · prices hidden from recipient' : ''}</small>
            </div>
          )}
          <p className="small muted">If unavailable: {order.substitution_preference === 'similar' ? 'similar substitute is OK' : 'contact me first'}</p>
        </section>
      </div>

      <section className="card pad">
        <h2 className="h3">Items</h2>
        <ul className="order-items">
          {order.items.map((i) => (
            <li key={i.id}>
              <ProductImage src={i.image_url} alt={i.product_name} className="oi-img" />
              <div className="oi-main">
                <strong>{i.product_name}</strong>
                <small className="muted">{qtyText(i.quantity, i.unit)} × {inr(i.unit_price)}{i.options?.length ? ` · ${i.options.map((o) => o.name).join(', ')}` : ''}</small>
                {i.substitution && i.substitution.status !== 'proposed' && (
                  <small className={i.substitution.status === 'approved' ? 'ok-text' : 'warn-text'}>
                    {i.substitution.status === 'approved' ? `Substituted with ${i.substitution.name}` : 'Substitute declined — we will contact you'}
                  </small>
                )}
              </div>
              <span>{inr(i.line_total)}</span>
            </li>
          ))}
        </ul>
        <div className="sum-row"><span>Item total</span><span>{inr(order.subtotal)}</span></div>
        {Number(order.discount_total) > 0 && <div className="sum-row ok-text"><span>{order.source === 'price_request' ? 'Discount (agreed price)' : 'Discount'}</span><span>−{inr(order.discount_total)}</span></div>}
        <div className="sum-row"><span>{order.source === 'web' || !order.source ? 'Delivery' : 'Delivery & decoration'}</span><span className={order.first_order_offer ? 'ok-text' : ''}>{Number(order.delivery_fee) ? inr(order.delivery_fee) : order.first_order_offer ? t('offer_free_first') : t('free')}</span></div>
        <div className="sum-row sum-total"><span>Total</span><strong>{inr(order.total)}</strong></div>
        <p className="small">Payment: <strong>{order.payment_method === 'cod' ? 'Cash on delivery' : 'UPI'}</strong> · <span className={`pay pay-${order.payment_status}`}>{PAYMENT_TEXT[order.payment_status]}</span></p>

        {order.payment_method === 'upi' && ['pending', 'failed'].includes(order.payment_status) && !ended && (
          <form className="alert alert-info stack-sm" onSubmit={sendRef}>
            <span>Pay <strong>{inr(order.total)}</strong> to UPI ID <strong className="mono">{upi?.upi_id}</strong>, then enter the UTR / reference number.</span>
            <div className="row-gap">
              <input value={upiRef} onChange={(e) => setUpiRef(e.target.value.trim())} placeholder="UTR number" maxLength={60} aria-label="UTR number" />
              <button className="btn btn-primary btn-sm" disabled={busy || upiRef.length < 6}>Submit</button>
            </div>
          </form>
        )}
      </section>

      <section className="card pad row-between wrap">
        <div>
          <strong>{t('help_title')}</strong>
          <p className="muted small">{t('help_quote')} {order.order_number}</p>
        </div>
        <div className="help-actions">
          {store?.support_phone && (
            <a className="act-btn act-call" href={`tel:${store.support_phone.replace(/\s/g, '')}`}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z" /></svg>
              {t('call')}
            </a>
          )}
          {store?.support_whatsapp && (
            <a className="act-btn act-wa" target="_blank" rel="noreferrer" href={`https://wa.me/${store.support_whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(`Hi, about order ${order.order_number}`)}`}>
              <WaGlyph size={19} /> WhatsApp
            </a>
          )}
          {order.status === 'placed' && <button className="act-btn act-cancel" onClick={cancel} disabled={busy}>✕ {t('cancel_order')}</button>}
          {(order.source === 'web' || !order.source) && <button className="act-btn act-reorder" onClick={() => reorder(order.id)} disabled={reorderBusy === order.id}>🔁 {t('reorder')}</button>}
        </div>
      </section>
    </div>
  );
}
