import { EVENT_LABEL, fmtTime, fmtDateTime, money, qtyLabel, perUnit } from './format.js';
import { Steps } from './ui.jsx';
import { useT, tr } from './i18n.jsx';

export function OrderItems({ items }) {
  return (
    <div className="stack" style={{ gap: '.55rem' }}>
      {items.map((it, i) => (
        <div key={it.product_id ?? `x${i}`} className="row between top">
          <div className="grow">
            <div className="strong">{it.product_name}</div>
            <div className="muted small">{qtyLabel(it.quantity, it.unit_label, it.unit_grams)} · {money(it.unit_price)} {it.unit_grams ? perUnit(it.unit_label, it.unit_grams) : tr('each')}{it.product_id == null ? ` · ${tr('written by the team')}` : ''}</div>
          </div>
          <div className="strong num">{money(it.line_total)}</div>
        </div>
      ))}
    </div>
  );
}

/** Progress for the customer: placed → accepted → packed → on the way → delivered */
export function OrderProgress({ order }) {
  if (['cancelled', 'rejected'].includes(order.status)) return null;
  const order_ = ['placed', 'accepted', 'ready', 'picked_up', 'delivered'];
  const idx = order_.indexOf(order.status);
  const at = { placed: order.placed_at, accepted: order.accepted_at, ready: order.ready_at, picked_up: order.picked_up_at, delivered: order.delivered_at };
  const steps = [
    { k: 'placed', title: 'Order placed', sub: order.source === 'price_request' ? 'Price agreed with our team' : 'Waiting for the shop to confirm', icon: '🧾' },
    { k: 'accepted', title: 'Shop is preparing your flowers', sub: order.agent_name ? `${order.agent_name} will deliver` : order.source === 'price_request' ? 'Our team will assign a delivery partner' : 'Finding a delivery partner nearby', icon: '🌸' },
    { k: 'ready', title: 'Packed and ready', sub: 'Waiting for pickup', icon: '📦' },
    { k: 'picked_up', title: 'On the way', sub: 'Share the OTP only when you receive the flowers', icon: '🛵' },
    { k: 'delivered', title: 'Delivered', icon: '🏠' },
  ];
  return (
    <Steps items={steps.map((s, i) => ({
      ...s,
      sub: at[s.k] ? `${fmtTime(at[s.k])}${s.k === 'delivered' ? '' : s.sub ? ` · ${s.sub}` : ''}` : (i === idx + 1 ? s.sub : undefined),
      state: i < idx || order.status === 'delivered' ? 'done' : i === idx ? 'current' : '',
    }))} />
  );
}

export function Timeline({ events }) {
  return (
    <div className="stack" style={{ gap: '.45rem' }}>
      {events.map((e, i) => (
        <div key={i} className="row top small">
          <span className="muted num nowrap" style={{ width: 132, flex: '0 0 auto' }}>{fmtDateTime(e.created_at)}</span>
          <span className="grow"><b>{tr(EVENT_LABEL[e.event] || e.event)}</b>{e.note ? <span className="muted"> — {e.note}</span> : null} <span className="faint tiny">({tr(e.actor_type)})</span></span>
        </div>
      ))}
    </div>
  );
}

export function Bill({ order, showSplit = false }) {
  return (
    <div className="bill">
      {Number(order.discount) > 0 ? (
        <>
          <div className="line"><span>Items</span><span className="num">{money(Number(order.items_total) + Number(order.discount), { exact: true })}</span></div>
          <div className="line" style={{ color: 'var(--ok, #15803d)' }}><span>Bargain discount</span><span className="num">− {money(order.discount, { exact: true })}</span></div>
        </>
      ) : <div className="line"><span>Items</span><span className="num">{money(order.items_total)}</span></div>}
      <div className="line"><span>Delivery fee</span><span className="num">{money(order.delivery_fee)}</span></div>
      <div className="line total"><span>Total</span><span className="num">{money(order.total)}</span></div>
      {showSplit && order.commission_amount != null && (
        <>
          <hr className="divider" />
          <div className="line small"><span className="muted">Platform commission ({Number(order.commission_pct)}%)</span><span className="num">{money(order.commission_amount, { exact: true })}</span></div>
          <div className="line small"><span className="muted">Shop earning</span><span className="num">{money(order.shop_earning, { exact: true })}</span></div>
          {order.agent_earning != null && <div className="line small"><span className="muted">Delivery partner earning</span><span className="num">{money(order.agent_earning, { exact: true })}</span></div>}
          {order.franchise_earning != null && <div className="line small"><span className="muted">{order.delivery_fee_to === 'franchise'
            ? `City earning (${Number(order.franchise_share_pct)}% of commission + delivery charge${Number(order.agent_earning) > 0 ? ' − partner pay' : ''})`
            : `City earning (${Number(order.franchise_share_pct)}% of platform income)`}</span><span className="num">{money(order.franchise_earning, { exact: true })}</span></div>}
          {order.hq_earning != null && <div className="line small"><span className="muted">Head office earning</span><span className="num">{money(order.hq_earning, { exact: true })}</span></div>}
        </>
      )}
    </div>
  );
}
