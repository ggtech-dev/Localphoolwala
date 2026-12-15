import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Async, Button, OrderStatus, ReasonDialog, Modal, StarInput, Textarea, useAction, Avatar, PageHead } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { MapView } from '@phoolwala/shared/map.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { OrderItems, OrderProgress, Bill } from '@phoolwala/shared/orders.jsx';
import { fmtDateTime, fmtDay, ago, PAYMENT, VEHICLES } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

const LIVE = ['placed', 'accepted', 'ready', 'picked_up'];

export default function OrderDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const order = useData(() => api.get(`/customer/orders/${id}`), [id], { pollMs: 8000 });
  const [cancel, setCancel] = useState(false);
  const [rate, setRate] = useState(false);

  return (
    <Async state={order}>
      {(o) => {
        const live = LIVE.includes(o.status);
        const pooja = o.source === 'price_request';
        const head = {
          placed: ['Waiting for the shop', `${o.shop_name} will confirm in a few minutes`],
          accepted: ['Preparing your flowers', o.agent_name ? `${o.agent_name} will pick them up` : pooja ? 'Our team will assign a delivery partner' : 'Finding a delivery partner nearby'],
          ready: ['Packed and ready', o.agent_name ? `${o.agent_name} is coming to the shop` : pooja ? 'Our team will assign a delivery partner' : 'Finding a delivery partner nearby'],
          picked_up: ['On the way to you', `${o.agent_name} is riding to your address`],
          delivered: ['Delivered', `Delivered ${fmtDateTime(o.delivered_at)}`],
          cancelled: ['Order cancelled', o.cancel_reason],
          rejected: ['The shop could not take this order', o.cancel_reason],
        }[o.status];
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
              <MapView route markers={[
                { id: 'shop', kind: 'shop', lat: o.shop_lat, lng: o.shop_lng, popup: o.shop_name },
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

            {!['cancelled', 'rejected'].includes(o.status) && <div className="card"><OrderProgress order={o} /></div>}

            <div className="card">
              <div className="card-head"><h3>{o.shop_name}</h3><a className="btn sm secondary" href={`tel:${o.shop_phone}`}><Icon name="phone" size={15} /> Call shop</a></div>
              <OrderItems items={o.items} />
              <hr className="divider" />
              <Bill order={o} />
              <p className="muted small mt-s">{PAYMENT[o.payment_method]} · placed {fmtDateTime(o.placed_at)}</p>
              {o.customer_note && <p className="small"><b>Your note:</b> {o.customer_note}</p>}
            </div>

            <div className="card">
              <h3>Delivery address</h3>
              <p style={{ margin: 0 }}><b>{o.address.label}</b> · {o.address.line1}{o.address.landmark ? `, ${o.address.landmark}` : ''}, {o.address.city} {o.address.pincode}</p>
              <p className="muted small" style={{ margin: 0 }}>{o.address.contact_name} · {o.address.contact_phone}</p>
            </div>

            {o.status === 'placed' && <Button variant="danger secondary" block onClick={() => setCancel(true)}>Cancel order</Button>}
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
