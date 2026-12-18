import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Empty, ErrorBox, QtyStepper, Modal, Textarea, Badge } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { money, qtyLabel, km, slabFor, slabRows, perUnit, gramsOf } from '@phoolwala/shared/format.js';
import WeightPicks from '../components/WeightPicks.jsx';
import { api } from '../api.js';
import { useStore, MAX_SHOPS } from '../store.jsx';
import { AddressForm } from '../components/AddressForm.jsx';

const KIND = {
  flowers: { icon: '💐', label: 'Flower shop' },
  fruits: { icon: '🍎', label: 'Fruit shop' },
  pooja: { icon: '🪔', label: 'Pooja store' },
};
const kindOf = (s) => KIND[s.shop_type] || KIND[s.items[0]?.department] || KIND.flowers;
const cartsOf = (shops) => shops.map((s) => ({ shop_id: s.id, items: s.items.map((i) => ({ product_id: i.product_id, quantity: i.qty })) }));

export default function Cart() {
  const store = useStore();
  const { user } = useSession();
  const nav = useNavigate();
  const [addressId, setAddressId] = useState(store.location?.address_id || null);
  const [payment, setPayment] = useState('cod');
  const [note, setNote] = useState('');
  const [adding, setAdding] = useState(false);
  const [quote, setQuote] = useState(null);
  const [quoteErr, setQuoteErr] = useState(null);
  const [placing, setPlacing] = useState(false);
  const [placeErr, setPlaceErr] = useState(null);

  const addrs = useData(() => (user ? api.get('/customer/addresses') : Promise.resolve([])), [user?.id]);
  useEffect(() => {
    if (!addressId && addrs.data?.length) setAddressId((addrs.data.find((a) => a.is_default) || addrs.data[0]).id);
  }, [addrs.data, addressId]);

  // one bill for the whole basket (1–3 shops), priced by the same database function the order uses
  const itemsKey = useMemo(() => JSON.stringify(store.items.map((i) => [i.shop_id, i.product_id, i.qty])), [store.items]);
  useEffect(() => {
    if (!user || !store.shops.length || !addressId) { setQuote(null); return; }
    let live = true;
    setQuoteErr(null);
    api.post('/customer/quote-cart', { carts: cartsOf(store.shops), address_id: addressId })
      .then((q) => live && setQuote(q)).catch((e) => { if (live) { setQuote(null); setQuoteErr(e); } });
    return () => { live = false; };
  }, [user, addressId, itemsKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!store.count) {
    return <Empty icon="🧺" title="Your cart is empty" action={<Link to="/" className="btn mt">Browse flowers</Link>}>Add flowers from any shop near you.</Empty>;
  }

  async function place() {
    setPlacing(true); setPlaceErr(null);
    try {
      const o = await api.post('/customer/orders', { carts: cartsOf(store.shops), address_id: addressId, payment_method: payment, note });
      store.clearCart();
      nav(`/orders/${o.id}`, { replace: true });
    } catch (e) { setPlaceErr(e); } finally { setPlacing(false); }
  }

  const addr = addrs.data?.find((a) => a.id === addressId);
  const many = store.shops.length > 1;
  const has = (k) => store.shops.some((s) => (s.shop_type || s.items[0]?.department) === k);
  const room = store.shops.length < MAX_SHOPS;
  const quoteOf = (id) => quote?.shops?.find((x) => Number(x.shop_id) === id);
  return (
    <div className="stack" style={{ maxWidth: 720, margin: '0 auto' }}>
      <h1>Checkout</h1>
      {many && (
        <div className="combo-note">
          <span className="combo-ico" aria-hidden="true">🛵</span>
          <div><b>One rider brings everything together</b><div className="small">{store.shops.length} shops · one delivery charge · one OTP at your door{quote ? ` · about ${quote.eta_minutes} min` : ''}</div></div>
        </div>
      )}

      {store.shops.map((sh) => {
        const k = kindOf(sh);
        const q = quoteOf(sh.id);
        return (
          <div className="card" key={sh.id}>
            <div className="card-head">
              <Link to={`/shop/${sh.id}`} className="row" style={{ color: 'inherit' }}>
                <span className="shop-cover" style={{ width: 44, height: 44, fontSize: '1.3rem', borderRadius: 12 }}>{k.icon}</span>
                <div><b>{sh.name}</b><div className="muted small">{k.label}{q ? ` · ${km(q.distance_km)}` : ''} · Add more from this shop</div></div>
              </Link>
              {many
                ? <button type="button" className="link-btn small" onClick={() => store.removeShop(sh.id)}>Remove</button>
                : quote && <Badge tone="green"><Icon name="clock" size={13} /> {quote.eta_minutes} min</Badge>}
            </div>
            <div className="stack">
              {sh.items.map((i) => (
                <div key={i.product_id} className="row">
                  {i.image_url && <img className="thumb" src={i.image_url} alt="" />}
                  <div className="grow">
                    <div className="strong">{store.nameOf(i)}</div>
                    <div className="muted small">{qtyLabel(i.qty, i.unit_label, i.unit_grams)} · {money(i.price)} {i.unit_grams ? perUnit(i.unit_label, i.unit_grams) : gramsOf(i.unit_label) ? `/ ${i.unit_label}` : 'each'}</div>
                    <WeightPicks unitLabel={i.unit_label} unitGrams={i.unit_grams} maxQty={i.max_qty || 50} qty={i.qty} total={false} onPick={(q) => store.setQty({ id: sh.id, shop_name: sh.name, shop_type: sh.shop_type }, { id: i.product_id, ...i }, q)} />
                  </div>
                  <div className="stack" style={{ justifyItems: 'end', gap: '.3rem' }}>
                    <QtyStepper value={i.qty} max={i.max_qty || 50} onChange={(v) => store.setQty({ id: sh.id, shop_name: sh.name, shop_type: sh.shop_type }, { id: i.product_id, ...i }, v)} />
                    <span className="strong num small">{money(i.qty * Number(i.price))}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {/* the reason for combined orders: the oil, camphor or agarbatti a customer needs with the flowers */}
      {room && !has('pooja') && (
        <Link to="/pooja" className="combo-suggest">
          <span className="combo-ico" aria-hidden="true">🪔</span>
          <span className="grow"><b>Need kumkum, camphor, agarbatti or deepam oil?</b><span className="small">Add from a pooja store near you. Same rider, one delivery.</span></span>
          <Icon name="chevron" size={16} />
        </Link>
      )}
      {room && !has('flowers') && (
        <Link to="/" className="combo-suggest">
          <span className="combo-ico" aria-hidden="true">🌸</span>
          <span className="grow"><b>Add fresh flowers</b><span className="small">Garlands, loose flowers and pooja packs from shops near you, in the same delivery.</span></span>
          <Icon name="chevron" size={16} />
        </Link>
      )}

      {!user ? (
        <div className="card center stack">
          <div style={{ fontSize: '2rem' }}>🔐</div>
          <h3>Sign in to place your order</h3>
          <p className="muted">We need your mobile number so the shop and delivery partner can reach you.</p>
          <Link className="btn block" to="/login?next=/cart">Sign in or create account</Link>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="card-head"><h3>Deliver to</h3><button className="link-btn small" onClick={() => setAdding(true)}>+ New address</button></div>
            {addrs.data?.length ? (
              <div className="stack" style={{ gap: '.5rem' }}>
                {addrs.data.map((a) => (
                  <label key={a.id} className="row top" style={{ padding: '.7rem', border: `1.5px solid ${a.id === addressId ? 'var(--accent)' : 'var(--line)'}`, borderRadius: 14, cursor: 'pointer', background: a.id === addressId ? 'var(--accent-50)' : '#fff' }}>
                    <input type="radio" name="addr" checked={a.id === addressId} onChange={() => setAddressId(a.id)} style={{ accentColor: 'var(--accent)', marginTop: 4 }} />
                    <div className="grow">
                      <b>{a.label}</b> {!a.serviceable_city && <Badge tone="red">Outside delivery area</Badge>}
                      <div className="small">{a.line1}{a.landmark ? `, ${a.landmark}` : ''}, {a.city} {a.pincode}</div>
                      <div className="muted small">{a.contact_name} · {a.contact_phone}</div>
                    </div>
                  </label>
                ))}
              </div>
            ) : <Button block variant="soft" onClick={() => setAdding(true)}><Icon name="pin" /> Add delivery address</Button>}
          </div>

          <div className="card">
            <h3>Payment</h3>
            <div className="grid-2 mt-s">
              {[['cod', '💵', 'Cash on delivery', 'Pay the delivery partner'], ['upi_on_delivery', '📱', 'UPI on delivery', 'Scan & pay at your door']].map(([v, e, t, s]) => (
                <label key={v} className="row" style={{ padding: '.75rem', border: `1.5px solid ${payment === v ? 'var(--accent)' : 'var(--line)'}`, borderRadius: 14, cursor: 'pointer', background: payment === v ? 'var(--accent-50)' : '#fff' }}>
                  <input type="radio" name="pay" checked={payment === v} onChange={() => setPayment(v)} style={{ accentColor: 'var(--accent)' }} />
                  <span style={{ fontSize: '1.4rem' }}>{e}</span><div><b>{t}</b><div className="muted small">{s}</div></div>
                </label>
              ))}
            </div>
            <Textarea className="mt" label="Note for the shop (optional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Tie the garland with a red thread" maxLength={300} />
          </div>

          <div className="card">
            <h3>Bill</h3>
            {quoteErr && <ErrorBox error={quoteErr} />}
            {quote && (
              <div className="bill mt-s">
                {quote.shops.map((x) => (
                  <div className="line" key={x.shop_id}><span>{many ? x.shop_name : 'Items'} ({x.item_count})</span><span className="num">{money(x.items_total)}</span></div>
                ))}
                <div className="line"><span>Delivery fee <span className="muted small">({quote.delivery_fee_slabs?.length ? `${slabFor(quote.items_total, quote.delivery_fee_slabs)} · ` : ''}{many ? `one rider, ${quote.shop_count} shops` : km(quote.shops[0]?.distance_km)})</span></span><span className="num">{money(quote.delivery_fee)}</span></div>
                {quote.delivery_fee_slabs?.length > 0 && (
                  <div className="fee-slabs tiny muted" aria-label="Delivery charges by order size">
                    {slabRows(quote.delivery_fee_slabs).map((r) => <span key={r.label} className={r.fee === Number(quote.delivery_fee) ? 'on' : ''}>{r.label}: <b>{money(r.fee)}</b></span>)}
                  </div>
                )}
                <div className="line total"><span>To pay</span><span className="num">{money(quote.total)}</span></div>
                {quote.below_minimum && <div className="alert warn small"><span>ℹ️</span><div>Minimum order is {money(quote.min_order_amount)} (items only). Add {money(Number(quote.min_order_amount) - Number(quote.items_total))} more.</div></div>}
              </div>
            )}
            {!quote && !quoteErr && <p className="muted small">{addressId ? 'Calculating…' : 'Choose an address to see the delivery fee.'}</p>}
          </div>

          <ErrorBox error={placeErr} />
          <Button size="lg" block loading={placing} disabled={!quote || quote.below_minimum || !addr} onClick={place}>
            Place order {quote ? `· ${money(quote.total)}` : ''}
          </Button>
          <p className="tiny muted center">By placing the order you agree to pay {payment === 'cod' ? 'cash' : 'by UPI'} when it arrives. You can cancel until {many ? 'a shop accepts' : 'the shop accepts'}.</p>
        </>
      )}

      <Modal open={adding} title="New delivery address" onClose={() => setAdding(false)}>
        <AddressForm start={store.location} onCancel={() => setAdding(false)} onSaved={(a) => { setAdding(false); addrs.reload(); setAddressId(a.id); store.setLocation({ lat: Number(a.lat), lng: Number(a.lng), label: a.label, text: a.line1, address_id: a.id }); }} />
      </Modal>
    </div>
  );
}
