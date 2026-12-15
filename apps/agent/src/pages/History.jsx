import { useState } from 'react';
import { Async, Empty, OrderStatus, Modal } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { OrderItems, Timeline } from '@phoolwala/shared/orders.jsx';
import { money, fmtDateTime, km } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

export default function History() {
  const list = useData(() => api.get('/agent/orders'), []);
  const [id, setId] = useState(null);
  const detail = useData(() => (id ? api.get(`/agent/orders/${id}`) : Promise.resolve(null)), [id]);
  return (
    <div className="stack" style={{ maxWidth: 760, margin: '0 auto' }}>
      <h1 style={{ margin: 0 }}>Your trips</h1>
      <Async state={list}>
        {(rows) => rows.length ? (
          <div className="card pad-0">
            {rows.map((o) => (
              <button key={o.id} className="list-item" onClick={() => setId(o.id)}>
                <div className="grow">
                  <div className="row between"><b>{o.order_no}</b><OrderStatus status={o.status} /></div>
                  <div className="small muted">{fmtDateTime(o.placed_at)} · {o.shop_name} → {o.customer_name} · {km(o.distance_km)}</div>
                </div>
                <div className="right"><div className="strong">{o.status === 'delivered' ? money(o.total) : '—'}</div><div className="tiny muted">{o.collected_via === 'upi' ? '📱 UPI' : o.collected_via === 'cash' ? '💵 Cash' : 'order value'}{Number(o.agent_earning) > 0 && o.status === 'delivered' ? ` · earned ${money(o.agent_earning)}` : ''}</div></div>
              </button>
            ))}
          </div>
        ) : <div className="card"><Empty icon="🛵" title="No trips yet">Go online to get your first delivery.</Empty></div>}
      </Async>
      <Modal open={!!id} title={detail.data?.order_no || 'Trip'} onClose={() => setId(null)}>
        <Async state={detail}>
          {(o) => o && (
            <div className="stack">
              <div className="row between"><OrderStatus status={o.status} lg /><b>{o.collected_via ? `${o.collected_via === 'upi' ? '📱 UPI' : '💵 Cash'} ${money(o.total, { exact: true })}` : money(o.total, { exact: true })}{Number(o.agent_earning) > 0 ? ` · earned ${money(o.agent_earning)}` : ''}</b></div>
              <div className="small"><b>From</b> {o.shop_name}<br /><b>To</b> {o.address.contact_name}, {o.address.line1}</div>
              <OrderItems items={o.items} />
              <Timeline events={o.events} />
            </div>
          )}
        </Async>
      </Modal>
    </div>
  );
}
