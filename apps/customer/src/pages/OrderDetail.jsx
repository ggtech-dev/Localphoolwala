import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Async, Button, OrderStatus, ReasonDialog, Modal, StarInput, Textarea, useAction, Avatar, PageHead, Badge } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { MapView } from '@phoolwala/shared/map.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { OrderItems, OrderProgress, Bill } from '@phoolwala/shared/orders.jsx';
import { fmtDateTime, fmtDay, ago, money, PAYMENT, VEHICLES } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

const LIVE = ['placed', 'accepted', 'ready', 'picked_up'];
const KIND_ICON = { flowers: '💐', fruits: '🍎', pooja: '🪔' };

/** A combined order (2–3 shops, one rider): one headline for the whole delivery */
function groupHead(o) {
  const [title, sub] = groupHeadBase(o);
  // a shop that could not take its part: say so at the top, not only in the list below
  const dropped = o.group.parts.filter((p) => ['cancelled', 'rejected'].includes(p.status));
  const live = o.group.parts.length - dropped.length;
  if (!dropped.length || !live) return [title, sub];
  const who = dropped.map((p) => p.shop_name).join(' and ');
  return [title, `${sub}. ${who} could not take ${dropped.length > 1 ? 'their' : 'its'} part — you do not pay for it, and the delivery charge is for the rest only.`];
}

function groupHeadBase(o) {
  const parts = o.group.parts.filter((p) => !['cancelled', 'rejected'].includes(p.status));
  const n = parts.length;
  const count = (st) => parts.filter((p) => st.includes(p.status)).length;
  if (!n) return ['Order cancelled', o.cancel_reason];
  if (count(['delivered']) === n) return ['Delivered', `Everything from ${n} shop${n > 1 ? 's' : ''}, delivered ${fmtDateTime(o.delivered_at)}`];
  if (count(['placed'])) return ['Waiting for the shops', `${n - count(['placed'])} of ${n} shop${n > 1 ? 's' : ''} confirmed`];
  if (count(['picked_up']) === n) return ['On the way to you', `${o.agent_name} has everything and is riding to your address`];
  if (count(['picked_up'])) return ['Rider is collecting your order', `Picked up from ${count(['picked_up'])} of ${n} shops`];
  return ['Preparing your order', o.agent_name ? `${o.agent_name} will collect from all ${n} shops` : 'Finding a delivery partner nearby'];
}

export default function OrderDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const order = useData(() => api.get(`/customer/orders/${id}`), [id], { pollMs: 8000 });
  const [cancel, setCancel] = useState(false);
  const [rate, setRate] = useState(false);

  return (
    <Async state={order}>
      {(o) => {
        const g = o.group;
        const parts = g?.parts || [];
        const live = g ? parts.some((p) => LIVE.includes(p.status)) : LIVE.includes(o.status);
        const canCancel = g ? parts.every((p) => ['placed', 'cancelled', 'rejected'].includes(p.status)) && parts.some((p) => p.status === 'placed') : o.status === 'placed';
        const pooja = o.source === 'price_request';
        const head = g ? groupHead(o) : {
          placed: ['Waiting for the shop', `${o.shop_name} will confirm in a few minutes`],
          accepted: ['Preparing your flowers', o.agent_name ? `${o.agent_name} will pick them up` : pooja ? 'Our team will assign a delivery partner' : 'Finding a delivery partner nearby'],
          ready: ['Packed and ready', o.agent_name ? `${o.agent_name} is coming to the shop` : pooja ? 'Our team will assign a delivery partner' : 'Finding a delivery partner nearby'],
          picked_up: ['On the way to you', `${o.agent_name} is riding to your address`],
          delivered: ['Delivered', `Delivered ${fmtDateTime(o.delivered_at)}`],
          cancelled: ['Order cancelled', o.cancel_reason],
          rejected: ['The shop could not take this order', o.cancel_reason],
        }[o.status];
        const shopPins = g ? parts.filter((p) => LIVE.includes(p.status)).map((p) => ({ id: `shop-${p.id}`, kind: 'shop', lat: p.shop_lat, lng: p.shop_lng, popup: p.shop_name }))
          : [{ id: 'shop', kind: 'shop', lat: o.shop_lat, lng: o.shop_lng, popup: o.shop_name }];
        return (
          <div className="stack" style={{ maxWidth: 760, margin: '0 auto' }}>
            <PageHead title={`Order ${o.order_no}`} back={() => nav('/orders')}><OrderStatus status={o.status} /></PageHead>

            <div className="status-hero" style={['cancelled', 'rejected'].includes(o.status) ? { background: 'linear-gradient(135deg,#7f1d1d,#991b1b)' } : o.status === 'delivered' ? { background: 'linear-gradient(135deg,#15803d,#14532d)' } : undefined}>
              <div className="row between top wrap">
                <div>
                  <h2>{head[0]}</h2>
                  <p>{head[1]}</p>
                </div>
                {live && (
                  <div className="stack" style={{ justifyItems: 'end', gap: '.3rem' }}>
                    <span className="small" style={{ color: 'rgba(255,255,255,.85)' }}>Delivery OTP</span>
                    <div className="otp" aria-label={`OTP ${o.delivery_otp}`}>{o.delivery_otp.split('').map((d, i) => <span key={i}>{d}</span>)}</div>
                  </div>
                )}
              </div>
              {live && <p className="small mt-s" style={{ opacity: 0.9 }}>Share the OTP with the delivery partner only after you receive your flowers.</p>}
            </div>

            {live && (
              <MapView route={!g} markers={[
                ...shopPins,
                ...(o.agent_lat ? [{ id: 'agent', kind: 'agent', lat: o.agent_lat, lng: o.agent_lng, popup: `${o.agent_name} · updated ${ago(o.agent_location_at)}` }] : []),
                { id: 'drop', kind: 'drop', lat: o.drop_lat, lng: o.drop_lng, popup: 'Your address' },
              ]} />
            )}

            {o.agent_name && live && (
              <div className="card row">
                <Avatar name={o.agent_name} />
                <div className="grow"><b>{o.agent_name}</b><div className="muted small">Your delivery partner · {VEHICLES[o.agent_vehicle] || ''} {o.agent_vehicle_number || ''}</div></div>
                <a className="btn icon secondary" href={`tel:${o.agent_phone}`} aria-label="Call delivery partner"><Icon name="phone" /></a>
              </div>
            )}

            {pooja && (
              <div className="card row">
                <span style={{ fontSize: '1.6rem' }}>🪔</span>
                <div className="grow"><b>Pooja order · for {fmtDay(o.scheduled_for)}, {o.scheduled_slot}</b>
                  <div className="muted small">Price agreed with the LocalPhoolwala team{o.price_request_id ? <> · <Link to={`/price-requests/${o.price_request_id}`}>see the price talk</Link></> : null}</div></div>
              </div>
            )}

            {!g && !['cancelled', 'rejected'].includes(o.status) && <div className="card"><OrderProgress order={o} /></div>}

            {g && (
              <div className="card stack">
                <div className="card-head"><h3>Your order from {parts.length} shops</h3><Badge tone="gold">🛵 One delivery</Badge></div>
                <div className="group-parts">
                  {parts.map((p) => (
                    <div key={p.id} className={`group-part ${['cancelled', 'rejected'].includes(p.status) ? 'off' : ''}`}>
                      <div className="part-head">
                        <b>{KIND_ICON[p.shop_type] || '💐'} {p.shop_name}</b>
                        <span className="row" style={{ gap: '.4rem' }}><OrderStatus status={p.status} /><a className="btn sm secondary" href={`tel:${p.shop_phone}`} aria-label={`Call ${p.shop_name}`}><Icon name="phone" size={14} /></a></span>
                      </div>
                      <ul>{p.items.map((i, k) => <li key={k}><span>{i.quantity} × {i.product_name} <span className="muted">({i.unit_label})</span></span><span className="num">{money(i.line_total)}</span></li>)}</ul>
                      {p.cancel_reason && <p className="small muted" style={{ margin: '.3rem 0 0' }}>{p.status === 'rejected' ? 'Shop could not take it' : 'Cancelled'}: {p.cancel_reason}</p>}
                    </div>
                  ))}
                </div>
                <div className="bill">
                  <div className="line"><span>Items</span><span className="num">{money(g.items_total)}</span></div>
                  <div className="line"><span>Delivery fee <span className="muted small">(one rider, {g.live_count} shop{g.live_count === 1 ? '' : 's'})</span></span><span className="num">{money(g.delivery_fee)}</span></div>
                  <div className="line total"><span>{o.status === 'delivered' ? 'Paid' : 'To pay'}</span><span className="num">{money(g.total)}</span></div>
                </div>
                <p className="muted small" style={{ margin: 0 }}>{PAYMENT[o.payment_method]} · placed {fmtDateTime(o.placed_at)}</p>
                {o.customer_note && <p className="small" style={{ margin: 0 }}><b>Your note:</b> {o.customer_note}</p>}
              </div>
            )}

            {!g && <div className="card">
              <div className="card-head"><h3>{o.shop_name}</h3><a className="btn sm secondary" href={`tel:${o.shop_phone}`}><Icon name="phone" size={15} /> Call shop</a></div>
              <OrderItems items={o.items} />
              <hr className="divider" />
              <Bill order={o} />
              <p className="muted small mt-s">{PAYMENT[o.payment_method]} · placed {fmtDateTime(o.placed_at)}</p>
              {o.customer_note && <p className="small"><b>Your note:</b> {o.customer_note}</p>}
            </div>}

            <div className="card">
              <h3>Delivery address</h3>
              <p style={{ margin: 0 }}><b>{o.address.label}</b> · {o.address.line1}{o.address.landmark ? `, ${o.address.landmark}` : ''}, {o.address.city} {o.address.pincode}</p>
              <p className="muted small" style={{ margin: 0 }}>{o.address.contact_name} · {o.address.contact_phone}</p>
            </div>

            {canCancel && <Button variant="danger secondary" block onClick={() => setCancel(true)}>{g ? 'Cancel the whole order' : 'Cancel order'}</Button>}
            {o.status === 'delivered' && !o.shop_rating && <Button block onClick={() => setRate(true)}>⭐ Rate this order</Button>}
            {o.shop_rating && <div className="card center"><div className="muted small">You rated</div><div style={{ fontSize: '1.4rem', color: '#eab308' }}>{'★'.repeat(o.shop_rating)}<span style={{ color: '#e5dccf' }}>{'★'.repeat(5 - o.shop_rating)}</span></div>{o.rating_comment && <p className="small muted">“{o.rating_comment}”</p>}</div>}

            <ReasonDialog open={cancel} title="Cancel this order?" confirmText="Cancel order" onClose={() => setCancel(false)}
              presets={['Ordered by mistake', 'Want to change items', 'Delivery is taking too long', 'Found it elsewhere']}
              onConfirm={async (reason) => { await api.post(`/customer/orders/${o.id}/cancel`, { reason }); order.reload(); }} />
            <RateDialog open={rate} order={o} onClose={() => setRate(false)} onDone={() => { setRate(false); order.reload(); }} />
          </div>
        );
      }}
    </Async>
  );
}

function RateDialog({ open, order, onClose, onDone }) {
  const [shop, setShop] = useState(5);
  const [agent, setAgent] = useState(5);
  const [comment, setComment] = useState('');
  const [run, busy] = useAction();
  return (
    <Modal open={open} title="How was your order?" onClose={onClose}
      footer={<Button loading={busy} onClick={() => run(() => api.post(`/customer/orders/${order.id}/rate`, { shop_rating: shop, agent_rating: order.agent_name ? agent : null, comment }), 'Thank you for rating!').then(onDone)}>Submit</Button>}>
      <div className="stack">
        <div><div className="label">Flowers from {order.shop_name}</div><StarInput value={shop} onChange={setShop} /></div>
        {order.agent_name && <div><div className="label">Delivery by {order.agent_name}</div><StarInput value={agent} onChange={setAgent} /></div>}
        <Textarea label="Anything to tell us? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
      </div>
    </Modal>
  );
}
