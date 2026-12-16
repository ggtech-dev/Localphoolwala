import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Async, Badge, Button, DataTable, Empty, Input, Modal, ReasonDialog, Segmented, Select, Textarea, Loading, ErrorBox, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { money, fmtDateTime, fmtDay, ago, km } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { OrderDrawer } from './Orders.jsx';

/*
 * "Big pooja? Get your price" — requests come only to the city team (never straight to shops).
 * The team calls local shops, agrees a price with one shop, and sends the customer a price.
 * The customer can bargain 2 times (≥ 70 % of our price). Any price can be made 🔒 FINAL; after the customer's
 * 2nd counter-offer the next price is always final. Accepting places an order for the chosen shop, already accepted;
 * the city admin then assigns the rider of their choice (pooja orders are never offered to riders automatically).
 */

const STATUS = {
  new: ['Send a price', 'red'], countered: ['Customer bargained', 'red'], quoted: ['Waiting for customer', 'blue'],
  accepted: ['Order placed', 'green'], cancelled: ['Cancelled by customer', ''], declined: ['Declined', ''], expired: ['Expired', 'gold'],
};
const PrStatus = ({ r }) => <Badge tone={STATUS[r.status]?.[1]} dot>{STATUS[r.status]?.[0] || r.status}{r.status === 'quoted' && r.is_final ? ' · 🔒 final' : ''}</Badge>;
const qtyText = (q, unitGrams, unitLabel) => (unitGrams ? (q * unitGrams >= 1000 ? `${Math.round((q * unitGrams) / 100) / 10} kg` : `${q * unitGrams} g`) : `× ${q}${unitLabel ? ` (${unitLabel})` : ''}`);
const n = (v) => Number(v) || 0;

export default function PriceRequests({ onChange }) {
  useTitle('Price requests · pooja lists');
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState('waiting');
  const st = useData(() => api.get(`/admin/price-requests?tab=${tab}`), [tab], { pollMs: 15000 });
  const openId = Number(params.get('id')) || null;
  const setOpen = (id) => setParams(id ? { id: String(id) } : {}, { replace: true });
  const c = st.data?.counts || {};
  return (
    <div className="stack">
      <div className="alert">
        🪔 Customers send pooja lists from <b>God&apos;s Seasonal Flowers</b> (Ayyappa Padi Pooja, Satyanarayana Vratham, Gruhapravesam) or their own list.
        Call local shops, agree a price with one shop, then send the customer a price. They can bargain <b>2 times</b>; you can make any price <b>🔒 final</b>.
        When they accept, the order goes to that shop and <b>you choose the rider</b>.
      </div>
      <Segmented value={tab} onChange={setTab} options={[
        { value: 'waiting', label: 'To answer', count: n(c.waiting) },
        { value: 'customer', label: 'Waiting for customer', count: n(c.customer) },
        { value: 'ordered', label: 'Ordered', count: n(c.ordered) },
        { value: 'closed', label: 'Closed', count: n(c.closed) },
        { value: 'all', label: 'All' },
      ]} />
      <Async state={st}>
        {(d) => (d.requests.length ? (
          <div>
            <DataTable rows={d.requests} onRowClick={(r) => setOpen(r.id)} columns={[
              { key: 'request_no', label: 'Request', render: (r) => <span className="nowrap strong">{r.request_no}</span> },
              { key: 'title', label: 'Pooja', render: (r) => <span>{r.icon || '📝'} {r.title} <span className="muted small">· {r.line_count} items</span></span> },
              { key: 'customer_name', label: 'Customer', render: (r) => <span>{r.customer_name}<div className="muted small">{r.customer_phone}</div></span> },
              { key: 'pooja_date', label: 'Pooja day', render: (r) => <span className="nowrap">{fmtDay(r.pooja_date)}<div className="muted small">{r.time_slot}</div></span> },
              { key: 'status', label: 'Status', render: (r) => <PrStatus r={r} /> },
              { key: 'current_amount', label: 'Our price', num: true, render: (r) => (r.current_amount ? money(r.current_amount) : '–') },
              { key: 'customer_amount', label: 'Customer offer', num: true, render: (r) => (r.status === 'countered' ? <b>{money(r.customer_amount)}</b> : r.customer_amount ? money(r.customer_amount) : '–') },
              { key: 'counter_count', label: 'Bargains', num: true, render: (r) => `${r.counter_count}/2` },
              { key: 'shop_name', label: 'Shop', render: (r) => r.shop_name || '–' },
              { key: 'order_no', label: 'Order', render: (r) => (r.order_no ? <span className="nowrap">{r.order_no}{r.order_status && !r.order_agent_id && ['accepted', 'ready'].includes(r.order_status) ? <div><Badge tone="red">Assign rider</Badge></div> : null}</span> : '–') },
              { key: 'updated_at', label: 'Updated', render: (r) => <span className="nowrap small">{ago(r.updated_at)}</span> },
            ]} />
          </div>
        ) : <Empty icon="🪔" title={tab === 'waiting' ? 'Nothing to answer right now' : 'No price requests here'}>New pooja lists from customers appear under “To answer”.</Empty>)}
      </Async>
      <PriceRequestDrawer id={openId} onClose={() => setOpen(null)} onChanged={() => { st.reload(); onChange?.(); }} />
    </div>
  );
}

function PriceRequestDrawer({ id, onClose, onChanged }) {
  const st = useData(() => (id ? api.get(`/admin/price-requests/${id}`) : Promise.resolve(null)), [id], { pollMs: id ? 15000 : 0 });
  const [orderOpen, setOrderOpen] = useState(null);
  const [declining, setDeclining] = useState(false);
  const [run, busy] = useAction();
  const r = st.data;
  const openTalk = r && ['new', 'quoted', 'countered'].includes(r.status);
  const canQuote = r && (r.status === 'new' || r.status === 'countered' || (r.status === 'quoted' && !r.is_final));
  const act = (fn, msg) => run(async () => { const x = await fn(); st.setData(x); onChanged(); return x; }, msg);

  return (
    <Modal open={Boolean(id)} wide title={r ? `${r.request_no} · ${r.title}` : 'Price request'} onClose={onClose}
      footer={openTalk ? <Button variant="danger secondary" onClick={() => setDeclining(true)}>Decline request</Button> : null}>
      {!r && st.loading && <Loading />}
      {!r && st.error && <ErrorBox error={st.error} onRetry={st.reload} />}
      {r && (
        <div className="stack">
          <div className="row wrap between">
            <div className="row wrap">
              <PrStatus r={r} />
              <Badge>Bargains used {r.counter_count}/2</Badge>
              {r.status === 'quoted' && r.expires_at && <Badge tone="gold">Price open until {fmtDateTime(r.expires_at)}</Badge>}
            </div>
            <span className="muted small">Sent {fmtDateTime(r.created_at)}</span>
          </div>
          {r.close_reason && <div className="alert">{STATUS[r.status]?.[0]}: {r.close_reason}</div>}

          <div className="grid-3">
            <div className="card flat"><div className="tiny muted strong">CUSTOMER</div><div className="strong">{r.customer_name}</div>
              <div className="small"><a href={`tel:${r.customer_phone}`}>📞 {r.customer_phone}</a></div>
              <div className="small muted">{r.address.contact_name} · {r.address.contact_phone}</div></div>
            <div className="card flat"><div className="tiny muted strong">POOJA</div><div className="strong">{fmtDay(r.pooja_date)} · {r.time_slot}</div>
              <div className="small muted">{[r.address.line1, r.address.landmark, r.address.city, r.address.pincode].filter(Boolean).join(', ')}</div></div>
            <div className="card flat"><div className="tiny muted strong">CUSTOMER NOTE</div><div className="small">{r.customer_note || <span className="muted">No note</span>}</div></div>
          </div>

          <div className="grid-2" style={{ alignItems: 'start' }}>
            <div className="card flat">
              <h3>Customer&apos;s list ({r.items.length + r.extras.length})</h3>
              <ul className="small" style={{ margin: 0, paddingLeft: '1.1rem' }}>
                {r.items.map((i) => <li key={i.product_id}>{i.name} <b>{qtyText(i.quantity, i.unit_grams, i.unit_label)}</b></li>)}
                {r.extras.map((x, k) => <li key={`x${k}`}>✍️ {x.name}{x.quantity ? <b> × {x.quantity}</b> : null} <span className="muted">(written)</span></li>)}
              </ul>
            </div>
            <div className="card flat">
              <h3>Price talk</h3>
              {!r.offers.length && <p className="muted small">No price sent yet.</p>}
              <div className="stack" style={{ gap: '.4rem' }}>
                {r.offers.map((o) => (
                  <div key={o.id} className="row between small" style={{ padding: '.4rem .6rem', borderRadius: 10, background: o.side === 'team' ? 'var(--brand-50)' : 'var(--blue-50)' }}>
                    <span><b>{o.side === 'team' ? `Team${o.admin_name ? ` (${o.admin_name})` : ''}` : 'Customer'}</b> · {fmtDateTime(o.created_at)}{o.shop_name ? ` · ${o.shop_name}` : ''}
                      {o.message ? <div className="muted">“{o.message}”</div> : null}</span>
                    <span className="strong num nowrap">{money(o.amount, { exact: true })}{o.is_final ? ' 🔒' : ''}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {r.status === 'countered' && (
            <div className="alert warn row wrap between">
              <span>The customer offers <b>{money(r.customer_amount, { exact: true })}</b> (our price was {money(r.current_amount, { exact: true })}).
                {r.counter_count >= 2 ? ' This was their last bargain — your next price will be FINAL.' : ''}</span>
              <Button loading={busy} onClick={() => act(() => api.post(`/admin/price-requests/${r.id}/accept-counter`), `Accepted ${money(r.customer_amount)} — order placed`)}>
                ✅ Accept {money(r.customer_amount, { exact: true })} → place order
              </Button>
            </div>
          )}

          {canQuote && <QuoteForm key={`${r.id}-${r.offers.length}`} r={r} busy={busy} onSend={(body) => act(() => api.post(`/admin/price-requests/${r.id}/quote`, body), body.final ? 'FINAL price sent' : 'Price sent to the customer')} />}
          {r.status === 'quoted' && r.is_final && <div className="alert">🔒 You sent the FINAL price. The customer can only accept it or cancel now.</div>}

          {r.status === 'accepted' && (
            <div className="alert success row wrap between">
              <span>✅ Price agreed: <b>{money(r.current_amount, { exact: true })}</b> · order <b>{r.order_no}</b> for {r.shop_name}.
                {['accepted', 'ready'].includes(r.order_status) && !r.order_agent_id ? ' Choose the rider now.' : r.order_status ? ` Order is ${r.order_status.replace('_', ' ')}.` : ''}</span>
              <Button onClick={() => setOrderOpen(r.order_id)}>{['accepted', 'ready'].includes(r.order_status) && !r.order_agent_id ? '🛵 Assign rider' : 'Open order'}</Button>
            </div>
          )}
        </div>
      )}
      <ReasonDialog open={declining} title={`Decline ${r?.request_no || ''}`} confirmText="Decline request" onClose={() => setDeclining(false)}
        presets={['No shop has these flowers on that day', 'Too far for delivery', 'Customer could not be reached', 'Duplicate request']}
        onConfirm={(reason) => act(() => api.post(`/admin/price-requests/${r.id}/decline`, { reason }), 'Request declined')} />
      <OrderDrawer id={orderOpen} onClose={() => { setOrderOpen(null); st.reload(); onChanged(); }} />
    </Modal>
  );
}

/** Lines from the last price we sent, else from the customer's list priced from the shop's app menu */
function startLines(r, shop) {
  const last = [...r.offers].reverse().find((o) => o.side === 'team');
  if (last) return last.lines.map((l) => ({ ...l, unit_price: String(l.unit_price), quantity: String(l.quantity) }));
  return [
    ...r.items.map((i) => ({ product_id: i.product_id, name: i.name, quantity: String(i.quantity), unit_label: i.unit_label,
      unit_price: String(shop?.prices?.[i.product_id] ?? r.suggested_prices?.[i.product_id] ?? '') })),
    ...r.extras.map((x) => ({ product_id: null, name: x.name, quantity: String(Number.parseInt(x.quantity, 10) || 1), unit_label: 'piece', unit_price: '' })),
  ];
}

function QuoteForm({ r, busy, onSend }) {
  const last = [...r.offers].reverse().find((o) => o.side === 'team');
  const [shopId, setShopId] = useState(String(last ? r.shop_id : r.shops[0]?.id || ''));
  const shop = r.shops.find((s) => String(s.id) === shopId);
  const [lines, setLines] = useState(() => startLines(r, r.shops.find((s) => String(s.id) === String(last ? r.shop_id : r.shops[0]?.id))));
  const [fee, setFee] = useState(last ? String(Number(last.delivery_fee)) : '');
  const [slabFee, setSlabFee] = useState(null);
  const [amount, setAmount] = useState('');
  const [final, setFinal] = useState(false);
  const [message, setMessage] = useState('');
  const mustFinal = r.counter_count >= 2;

  const flowers = useMemo(() => lines.reduce((s, l) => s + n(l.quantity) * n(l.unit_price), 0), [lines]);
  useEffect(() => {
    const t = setTimeout(() => {
      api.get(`/admin/delivery-fee?items_total=${Math.round(flowers * 100) / 100}`).then((x) => {
        setSlabFee(x.delivery_fee);
        setFee((f) => (f === '' ? String(x.delivery_fee) : f));
      }).catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [flowers]);
  const full = Math.round((flowers + n(fee)) * 100) / 100;
  const price = amount === '' ? full : n(amount);
  const discount = Math.round((full - price) * 100) / 100;
  const lineOk = (l) => l.name.trim().length >= 2 && /^\d+$/.test(String(l.quantity)) && n(l.quantity) >= 1 && n(l.unit_price) > 0;
  const problems = [];
  if (!shop) problems.push('choose the shop');
  if (!lines.length) problems.push('add at least one line');
  if (lines.some((l) => !lineOk(l))) problems.push('every line needs a name, a whole quantity and a price');
  if (fee === '' || n(fee) < 0) problems.push('delivery charge');
  if (price > full) problems.push(`the price cannot be more than the full total ${money(full, { exact: true })}`);
  if (price < n(fee) + 1) problems.push('the price must be more than the delivery charge');
  if (r.status === 'countered' && price <= n(r.customer_amount)) problems.push(`to agree at ${money(r.customer_amount)} use “Accept” above`);
  if (r.current_amount && price > n(r.current_amount)) problems.push(`not more than your last price ${money(r.current_amount, { exact: true })}`);

  const set = (i, k) => (e) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: e.target.value } : l)));
  const fillFromShop = () => setLines((ls) => ls.map((l) => (l.product_id && shop?.prices?.[l.product_id] != null ? { ...l, unit_price: String(shop.prices[l.product_id]) } : l)));

  return (
    <div className="card flat stack">
      <div className="card-head"><h3>{last ? 'Send a new price' : 'Send our price'}</h3>{r.status === 'countered' && <span className="small muted">or answer the customer with a new price</span>}</div>
      <div className="row wrap" style={{ alignItems: 'end' }}>
        <Select className="grow" label="1. Shop you agreed the price with (call them first)" value={shopId} onChange={(e) => setShopId(e.target.value)}
          options={[{ value: '', label: 'Choose a shop' }, ...r.shops.map((s) => ({ value: String(s.id), label: `${{ fruits: '🍎 ', pooja: '🪔 ' }[s.shop_type] || ''}${s.shop_name} · ${km(s.distance_km)} from customer · ${s.open_now ? 'open now' : 'closed now'}` }))]} />
        {shop && <a className="btn secondary" href={`tel:${shop.phone}`}>📞 Call {shop.owner_name} · {shop.phone}</a>}
        {shop && <Button variant="ghost" size="sm" onClick={fillFromShop}>Use this shop&apos;s app prices</Button>}
      </div>

      <div className="tiny muted strong">2. ITEMS AND PRICES (what the shop told you on the phone)</div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Item</th><th className="num">Qty</th><th>Unit</th><th className="num">Price / unit (₹)</th><th className="num">Total</th><th /></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td><input className="input" aria-label="Item" value={l.name} onChange={set(i, 'name')} maxLength={120} /></td>
                <td className="num"><input className="input" style={{ width: 80 }} aria-label="Quantity" inputMode="numeric" value={l.quantity} onChange={set(i, 'quantity')} /></td>
                <td><input className="input" style={{ width: 150 }} aria-label="Unit" value={l.unit_label || ''} onChange={set(i, 'unit_label')} maxLength={40} /></td>
                <td className="num"><input className={`input ${n(l.unit_price) > 0 ? '' : 'invalid'}`} style={{ width: 100 }} aria-label="Price per unit" inputMode="decimal" value={l.unit_price} onChange={set(i, 'unit_price')} /></td>
                <td className="num nowrap">{money(n(l.quantity) * n(l.unit_price), { exact: true })}</td>
                <td><button type="button" className="btn icon sm ghost" aria-label={`Remove ${l.name}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div><Button variant="ghost" size="sm" onClick={() => setLines((ls) => [...ls, { product_id: null, name: '', quantity: '1', unit_label: 'piece', unit_price: '' }])}>+ Add a line (e.g. coconuts, decoration)</Button></div>

      <div className="grid-3">
        <Input label="3. Delivery charge (₹)" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)}
          hint={slabFee != null ? `City slab for ${money(flowers)} of flowers: ₹${slabFee}` : ''} />
        <Input label={`4. Price to send (₹) — full total ${money(full, { exact: true })}`} inputMode="decimal" value={amount} placeholder={String(full)} onChange={(e) => setAmount(e.target.value)}
          hint={discount > 0 ? `Discount ${money(discount, { exact: true })} off the full total` : 'Leave empty to send the full total'} />
        <Textarea label="Message to customer (optional)" rows={2} maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. Fresh flowers on the morning of the pooja" />
      </div>
      <label className="row small" style={{ cursor: mustFinal ? 'default' : 'pointer' }}>
        <input type="checkbox" checked={final || mustFinal} disabled={mustFinal} onChange={(e) => setFinal(e.target.checked)} />
        <span><b>🔒 Make this the FINAL price</b> — the customer can only accept or cancel{mustFinal ? ' (always final after 2 bargains)' : ''}</span>
      </label>
      {slabFee != null && n(fee) !== slabFee && fee !== '' && <div className="small muted">Delivery charge differs from the city slab (₹{slabFee}). <Button variant="ghost" size="sm" onClick={() => setFee(String(slabFee))}>Use ₹{slabFee}</Button></div>}
      {problems.length > 0 && <div className="small" style={{ color: 'var(--red-700)' }}>Still needed: {problems.join(' · ')}</div>}
      <div className="row wrap">
        <Button loading={busy} disabled={problems.length > 0} onClick={() => onSend({
          shop_id: Number(shopId), delivery_fee: n(fee), amount: amount === '' ? null : price, final: final || mustFinal, message: message.trim() || null,
          lines: lines.map((l) => ({ product_id: l.product_id || null, name: l.name.trim(), quantity: Number(l.quantity), unit_label: (l.unit_label || '').trim() || null, unit_price: n(l.unit_price) })),
        })}>{final || mustFinal ? `🔒 Send FINAL price ${money(price, { exact: true })}` : `Send price ${money(price, { exact: true })}`}</Button>
        <span className="small muted">Customer pays cash on delivery · {`flowers ${money(Math.max(0, price - n(fee)), { exact: true })} + delivery ${money(n(fee))}`}</span>
      </div>
    </div>
  );
}
