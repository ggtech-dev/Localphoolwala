import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../store.jsx';
import { useFetch, SignInForm, Spinner, ErrorBox, Steps } from '../components.jsx';
import { useCartQuote } from './Cart.jsx';
import { inr, fmtTime, dayLabel, qtyText } from '../format.js';

const EMPTY_ADDRESS = { contact_name: '', contact_phone: '', line1: '', line2: '', landmark: '', city: 'Siddipet', pincode: '', label: 'Home', latitude: null, longitude: null, location_accuracy_m: null };
const mapsLink = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

export default function CheckoutPage() {
  const { cart, customer, setCustomer, authReady, config, t, clearCart, notify, nameOf } = useApp();
  const navigate = useNavigate();

  // ---- form state ----
  const [isGift, setIsGift] = useState(false);
  const [gift, setGift] = useState({ recipient_name: '', recipient_phone: '', sender_name: '', message: '', card_language: 'en', hide_price: true });
  const [addressId, setAddressId] = useState('new');
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [saveAddress, setSaveAddress] = useState(true);
  const [date, setDate] = useState(null);
  const [delivery, setDelivery] = useState(null); // { type: 'asap' } | { type: 'slot', slot_id }
  const [substitution, setSubstitution] = useState('contact');
  const [payment, setPayment] = useState(null);
  const [upiRef, setUpiRef] = useState('');
  const [note, setNote] = useState('');
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState(null);
  const placedRef = useRef(false);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState(null);

  const areas = useFetch('/delivery/areas');
  const addresses = useFetch(customer ? '/me/addresses' : null, [customer?.id]);

  useEffect(() => {
    if (config && !date) setDate(config.today);
    if (config && !payment) setPayment(config.payment_methods[0]?.code || null);
  }, [config, date, payment]);

  // Prefill with the default saved address
  useEffect(() => {
    if (addresses.data?.length && addressId === 'new' && !isGift && !address.line1) {
      const a = addresses.data[0];
      setAddressId(String(a.id));
      setAddress({ ...EMPTY_ADDRESS, ...a });
    }
  }, [addresses.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (customer && !address.contact_name && !isGift) {
      setAddress((a) => ({ ...a, contact_name: customer.name || '', contact_phone: customer.phone || '' }));
    }
  }, [customer]); // eslint-disable-line react-hooks/exhaustive-deps

  // Gift: recipient is the delivery contact
  // A gift goes to someone else's house, so the sender's own location is never sent with it
  const deliveryAddress = isGift
    ? { ...address, contact_name: gift.recipient_name, contact_phone: gift.recipient_phone, latitude: null, longitude: null, location_accuracy_m: null }
    : address;
  const pincodeOk = /^\d{6}$/.test(address.pincode);

  const { quote, error: quoteError } = useCartQuote({ date, pincode: address.pincode, delivery_type: delivery?.type });
  const leadHours = quote?.max_lead_hours || 0;
  // Which days can still be delivered for this pincode + cart (notice hours, full slots, closed days)
  const dates = useFetch(pincodeOk ? '/delivery/dates?pincode=' + address.pincode + '&lead_hours=' + leadHours : '/delivery/dates');
  const options = useFetch(pincodeOk && date ? `/delivery/options?pincode=${address.pincode}&date=${date}&lead_hours=${leadHours}` : null);

  // The chosen day cannot work (e.g. today, with an item that needs 24 hours' notice): jump to the first day that can
  const [movedFrom, setMovedFrom] = useState(null);
  useEffect(() => {
    const list = dates.data;
    if (!list || !date) return;
    const cur = list.find((d) => d.date === date);
    if (cur?.available !== false) return;
    const first = list.find((d) => d.available);
    if (first && first.date !== date) { setMovedFrom(date); setDate(first.date); setDelivery(null); }
  }, [dates.data, date]);

  // Drop a selected time that is no longer bookable
  useEffect(() => {
    const o = options.data;
    if (!o || !delivery) return;
    if (delivery.type === 'asap' && !o.asap?.available) setDelivery(null);
    if (delivery.type === 'slot' && !o.slots?.find((s) => s.id === delivery.slot_id && s.available)) setDelivery(null);
  }, [options.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!cart.length) return placedRef.current ? <Spinner label="Opening your order…" /> : <Navigate to="/cart" replace />;
  if (!config || !authReady) return <div className="container page"><Spinner /></div>;

  const chooseAddress = (id) => {
    setAddressId(id);
    if (id === 'new') setAddress({ ...EMPTY_ADDRESS, contact_name: isGift ? '' : customer?.name || '', contact_phone: isGift ? '' : customer?.phone || '' });
    else setAddress({ ...EMPTY_ADDRESS, ...addresses.data.find((a) => String(a.id) === id) });
  };

  const useMyLocation = () => {
    setLocError(null);
    if (!navigator.geolocation) { setLocError('This phone or browser cannot share location. Please type a landmark instead.'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setAddress((a) => ({
          ...a,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          location_accuracy_m: Math.round(pos.coords.accuracy || 0),
        }));
      },
      (err) => {
        setLocating(false);
        setLocError(err.code === 1
          ? 'Location permission was blocked. Allow location for this site in your browser settings, then tap again.'
          : 'Could not find your location. Turn on GPS / Location and tap again, or type a landmark.');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };
  const clearLocation = () => setAddress((a) => ({ ...a, latitude: null, longitude: null, location_accuracy_m: null }));
  const hasLocation = address.latitude != null && address.longitude != null && address.latitude !== '';

  const setA = (k) => (e) => setAddress((a) => ({ ...a, [k]: e.target.value }));
  const setG = (k) => (e) => setGift((g) => ({ ...g, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const problems = quote?.problems || [];
  const method = config.payment_methods.find((m) => m.code === payment);
  const missing = [];
  if (!customer) missing.push('sign in');
  if (isGift && (!gift.recipient_name || !/^[6-9]\d{9}$/.test(gift.recipient_phone))) missing.push("recipient's name and mobile");
  if (!isGift && (!address.contact_name || !/^[6-9]\d{9}$/.test(String(address.contact_phone).replace(/^\+?91/, '')))) missing.push('contact name and mobile');
  if (!address.line1) missing.push('house no. and street');
  if (!pincodeOk) missing.push(address.pincode ? 'a 6-digit pincode' : 'pincode');
  if (options.data && !options.data.area) missing.push('a serviceable pincode');
  if (!delivery) missing.push('delivery time');
  if (!payment) missing.push('payment method');
  if (problems.length) missing.push('fix unavailable items');
  if (quote?.below_minimum) missing.push(`minimum order ${inr(quote.area.min_order_amount)}`);

  const place = async () => {
    setError(null);
    setPlacing(true);
    try {
      const body = {
        items: cart.map((i) => ({ product_id: i.product_id, quantity: i.quantity, options: i.options })),
        delivery: { type: delivery.type, date, slot_id: delivery.slot_id || null },
        address: { ...deliveryAddress, contact_phone: String(deliveryAddress.contact_phone).replace(/^\+?91/, '') },
        save_address: addressId === 'new' && saveAddress,
        gift: isGift ? { enabled: true, ...gift } : { enabled: false },
        substitution_preference: substitution,
        note: note || null,
        payment_method: payment,
        payment_reference: payment === 'upi' && upiRef ? upiRef : null,
      };
      const order = await api('/orders', { method: 'POST', body });
      // Mark as placed BEFORE emptying the cart, so the "empty cart" redirect below cannot win the race
      placedRef.current = true;
      navigate(`/orders/${order.id}?placed=1`, { replace: true });
      clearCart();
      notify('Order placed! 🌸');
      api('/me').then(setCustomer).catch(() => {}); // first-order offer now used → hide the offer strip
    } catch (e) {
      setError(e.details?.problems ? `${e.message}: ${e.details.problems.map((p) => p.message).join('; ')}` : e.message);
      options.reload();
    } finally {
      setPlacing(false);
    }
  };

  const days = (dates.data || []).slice(0, 14);

  return (
    <div className="container page checkout">
      <h1>{t('checkout')}</h1>
      <Steps current={3} />
      <div className="cart-layout">
        <div className="stack">
          {/* 1. Sign in (only now) */}
          <section className="card pad">
            <h2 className="h3"><span className="num-badge">1</span> {customer ? 'Your account' : 'Sign in to book'}</h2>
            {customer ? (
              <p>Signed in as <strong>+91 {customer.phone}</strong>{customer.name ? ` (${customer.name})` : ''}</p>
            ) : (
              <>
                <p className="muted small">Your cart is saved. Sign in with your mobile number and password, or create an account in a few seconds.</p>
                <SignInForm compact />
              </>
            )}
          </section>

          {/* Steps 2–4 unlock after sign-in */}
          <fieldset className="checkout-steps stack" disabled={!customer} aria-describedby={customer ? undefined : 'signin-first'}>
          {!customer && <p id="signin-first" className="locked-note">🔒 Sign in above to choose the address, delivery time and payment.</p>}
          {/* 2. Who & where */}
          <section className="card pad">
            <h2 className="h3"><span className="num-badge">2</span> Delivery address</h2>
            <div className="seg" role="radiogroup" aria-label="Who is this for">
              <button role="radio" aria-checked={!isGift} className={!isGift ? 'on' : ''} onClick={() => setIsGift(false)}>For me</button>
              <button role="radio" aria-checked={isGift} className={isGift ? 'on' : ''} onClick={() => { setIsGift(true); if (addressId !== 'new') chooseAddress('new'); }}>🎁 Send as a gift</button>
            </div>

            {isGift && (
              <div className="gift-box">
                <div className="form-grid">
                  <label className="field"><span>Recipient name *</span><input value={gift.recipient_name} onChange={setG('recipient_name')} maxLength={80} /></label>
                  <label className="field"><span>Recipient mobile *</span><input inputMode="numeric" maxLength={10} value={gift.recipient_phone} onChange={(e) => setGift((g) => ({ ...g, recipient_phone: e.target.value.replace(/\D/g, '') }))} /></label>
                  <label className="field"><span>From (your name on the card)</span><input value={gift.sender_name} onChange={setG('sender_name')} maxLength={80} /></label>
                  <label className="field"><span>Greeting card language</span>
                    <select value={gift.card_language} onChange={setG('card_language')}>
                      <option value="en">English</option>
                      <option value="te">తెలుగు (Telugu)</option>
                    </select>
                  </label>
                </div>
                <label className="field">
                  <span>Greeting message <em className="muted">({300 - gift.message.length} left)</em></span>
                  <textarea rows={3} maxLength={300} value={gift.message} onChange={setG('message')}
                    placeholder={gift.card_language === 'te' ? 'పుట్టినరోజు శుభాకాంక్షలు!' : 'Happy birthday! With love…'} />
                </label>
                <label className="check"><input type="checkbox" checked={gift.hide_price} onChange={setG('hide_price')} /> Hide prices from the recipient</label>
              </div>
            )}

            {customer && !isGift && addresses.data?.length > 0 && (
              <div className="addr-choices">
                {addresses.data.map((a) => (
                  <label key={a.id} className={`addr-choice ${addressId === String(a.id) ? 'on' : ''}`}>
                    <input type="radio" name="addr" checked={addressId === String(a.id)} onChange={() => chooseAddress(String(a.id))} />
                    <span><strong>{a.label || 'Saved'}</strong> · {a.contact_name}<br /><small className="muted">{a.line1}, {a.city} {a.pincode}</small></span>
                  </label>
                ))}
                <label className={`addr-choice ${addressId === 'new' ? 'on' : ''}`}>
                  <input type="radio" name="addr" checked={addressId === 'new'} onChange={() => chooseAddress('new')} /> <span>+ New address</span>
                </label>
              </div>
            )}

            {(addressId === 'new' || isGift) && (
              <div className="form-grid">
                {!isGift && <label className="field"><span>Contact name *</span><input value={address.contact_name} onChange={setA('contact_name')} autoComplete="name" /></label>}
                {!isGift && <label className="field"><span>Contact mobile *</span><input inputMode="numeric" maxLength={10} value={address.contact_phone} onChange={(e) => setAddress((a) => ({ ...a, contact_phone: e.target.value.replace(/\D/g, '') }))} autoComplete="tel-national" /></label>}
                <label className="field span-2"><span>House no., street, area *</span><input value={address.line1} onChange={setA('line1')} autoComplete="street-address" /></label>
                <label className="field"><span>Apartment / floor</span><input value={address.line2 || ''} onChange={setA('line2')} /></label>
                <label className="field"><span>Landmark</span><input value={address.landmark || ''} onChange={setA('landmark')} placeholder="Near temple, opp. bus stop…" /></label>
                <label className="field"><span>City *</span><input value={address.city} onChange={setA('city')} /></label>
                <label className="field"><span>Pincode *</span><input inputMode="numeric" maxLength={6} value={address.pincode} onChange={(e) => setAddress((a) => ({ ...a, pincode: e.target.value.replace(/\D/g, '') }))} autoComplete="postal-code" aria-invalid={!!address.pincode && !pincodeOk} className={address.pincode && !pincodeOk ? 'invalid' : ''} />
                  {address.pincode && !pincodeOk && <small className="error-text">Pincode must be 6 digits ({address.pincode.length} typed)</small>}
                </label>
                {areas.data?.length > 0 && (
                  <div className="pin-chips span-2">
                    <span className="small muted">We deliver to — tap your area:</span>
                    {areas.data.flatMap((ar) => ar.pincodes.map((pc) => (
                      <button type="button" key={ar.id + pc} className={`pin-chip ${address.pincode === pc ? 'on' : ''}`}
                        onClick={() => setAddress((a) => ({ ...a, pincode: pc, city: a.city || ar.city }))}>
                        {ar.name} <strong>{pc}</strong>
                      </button>
                    )))}
                  </div>
                )}
                {customer && !isGift && <label className="check span-2"><input type="checkbox" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} /> Save this address for next time</label>}
              </div>
            )}
            {customer && !isGift && (
              <div className={`location-box ${hasLocation ? 'on' : ''}`}>
                {hasLocation ? (
                  <>
                    <p className="ok-text"><strong>📍 Exact location added ✓</strong>{address.location_accuracy_m ? <span className="muted small"> (within about {address.location_accuracy_m} m)</span> : null}</p>
                    <p className="small muted">The delivery person will use this pin to reach you.</p>
                    <div className="location-actions">
                      <a href={mapsLink(address.latitude, address.longitude)} target="_blank" rel="noreferrer">View on map</a>
                      <button type="button" className="link-btn" onClick={useMyLocation} disabled={locating}>{locating ? 'Finding…' : 'Update'}</button>
                      <button type="button" className="link-btn" onClick={clearLocation}>Remove</button>
                    </div>
                  </>
                ) : (
                  <>
                    <button type="button" className="btn btn-outline location-btn" onClick={useMyLocation} disabled={locating}>
                      {locating ? 'Finding your location…' : '📍 Use my current location'}
                    </button>
                    <p className="small muted">Are you at the delivery address now? Share your exact location so we reach your door easily. (Optional)</p>
                  </>
                )}
                {locError && <p className="error-text small" role="alert">{locError}</p>}
              </div>
            )}
            {pincodeOk && options.data && !options.data.area && <div className="alert alert-error">{options.data.reason}</div>}
            {options.data?.area && <p className="ok-text small">✓ We deliver to {options.data.area.name}{options.data.area.free_delivery_above ? ` · free delivery above ${inr(options.data.area.free_delivery_above)}` : ''}</p>}
          </section>

          {/* 3. When */}
          <section className="card pad">
            <h2 className="h3"><span className="num-badge">3</span> Delivery date &amp; time</h2>
            <div className="date-chips" role="radiogroup" aria-label="Delivery date">
              {days.map((d) => (
                <button key={d.date} role="radio" aria-checked={date === d.date} className={`chip ${date === d.date ? 'chip-on' : ''}`} disabled={d.closed || d.available === false} title={d.reason || (d.available === false ? 'No delivery times left on this day' : '')}
                  onClick={() => { setDate(d.date); setDelivery(null); setMovedFrom(null); }}>
                  {dayLabel(d.date, config.today)}{d.closed ? ' · closed' : d.available === false ? (leadHours > 0 && d.date < date ? ' · too soon' : ' · full') : ''}
                </button>
              ))}
              <input type="date" className="date-input" min={config.today} max={dates.data?.at(-1)?.date} value={date || ''} onChange={(e) => { setDate(e.target.value); setDelivery(null); }} aria-label="Pick another date" />
            </div>
            {!pincodeOk ? <p className="muted">Enter your pincode above to see delivery times.</p> : options.loading ? <Spinner label="Checking times…" /> : options.error ? <ErrorBox message={options.error} /> : options.data?.area && (
              <>
                {leadHours > 0 && (() => {
                  const slow = (quote?.lines || []).filter((l) => Number(l.lead_time_hours) >= leadHours).map((l) => nameOf(l));
                  return (
                    <p className="notice-note">
                      ⏰ <strong>{slow.length ? slow.join(', ') : 'Some items'}</strong> {slow.length > 1 ? 'need' : 'needs'} {leadHours} hours' notice to prepare
                      {movedFrom ? <> — so the earliest delivery is <strong>{dayLabel(date, config.today)}</strong>.</> : '.'}
                    </p>
                  );
                })()}
                {options.data.reason && !options.data.slots.length && <div className="alert alert-warn">{options.data.reason}</div>}
                <div className="slot-list" role="radiogroup" aria-label="Delivery time">
                  {date === config.today && !options.data.asap.hidden && (
                    <button role="radio" aria-checked={delivery?.type === 'asap'} disabled={!options.data.asap.available}
                      className={`slot slot-asap ${delivery?.type === 'asap' ? 'on' : ''}`} onClick={() => setDelivery({ type: 'asap' })}>
                      <strong>⚡ As soon as possible</strong>
                      {options.data.asap.available
                        ? <small>Arrives by about {fmtTime(options.data.asap.eta_at)} ({options.data.asap.eta_minutes} min){Number(options.data.asap.fee) > 0 ? ` · +${inr(options.data.asap.fee)}` : ''}</small>
                        : <small>{options.data.asap.reason}</small>}
                    </button>
                  )}
                  {options.data.slots.map((s) => (
                    <button key={s.id} role="radio" aria-checked={delivery?.slot_id === s.id} disabled={!s.available}
                      className={`slot ${delivery?.slot_id === s.id ? 'on' : ''}`} onClick={() => setDelivery({ type: 'slot', slot_id: s.id })}>
                      <strong>{s.label}</strong>
                      <small>{s.available ? (s.remaining <= 3 ? `Only ${s.remaining} left` : 'Available') : s.reason}</small>
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>

          {/* 4. Substitution + payment */}
          <section className="card pad">
            <h2 className="h3"><span className="num-badge">4</span> If a flower is unavailable</h2>
            <label className="radio-row"><input type="radio" checked={substitution === 'contact'} onChange={() => setSubstitution('contact')} /> <span><strong>Ask me first</strong> — we will call or message you before changing anything</span></label>
            <label className="radio-row"><input type="radio" checked={substitution === 'similar'} onChange={() => setSubstitution('similar')} /> <span><strong>A similar substitute is fine</strong> — same colour and value; we will tell you what changed</span></label>
            <label className="field"><span>Note for the florist (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Please ring the bell twice" /></label>
          </section>

          <section className="card pad">
            <h2 className="h3"><span className="num-badge">5</span> Payment</h2>
            {config.payment_methods.map((m) => (
              <label key={m.code} className={`pay-option ${payment === m.code ? 'on' : ''}`}>
                <input type="radio" name="pay" checked={payment === m.code} onChange={() => setPayment(m.code)} />
                <span>
                  <strong>{m.code === 'cod' ? '💵' : '📱'} {m.label}</strong>
                  {m.code === 'cod' && <small className="muted">Pay cash or UPI to the delivery person.</small>}
                </span>
              </label>
            ))}
            {method?.code === 'upi' && (
              <div className="alert alert-info stack-sm">
                <span>{method.instructions}</span>
                <span>UPI ID: <strong className="mono">{method.upi_id}</strong> ({method.payee_name}) — amount <strong>{inr(quote?.total || quote?.subtotal)}</strong></span>
                <label className="field"><span>UPI transaction / UTR number (you can also add this later)</span><input value={upiRef} onChange={(e) => setUpiRef(e.target.value.trim())} maxLength={60} /></label>
              </div>
            )}
          </section>
          </fieldset>
        </div>

        {/* Review */}
        <aside className="card pad summary">
          <h2 className="h3">Review your order</h2>
          {quoteError && <ErrorBox message={quoteError} />}
          <ul className="review-items">
            {(quote?.lines || []).map((l, i) => (
              <li key={i}>
                <span>{nameOf(l)} <small className="muted">× {qtyText(l.quantity, l.unit)}{l.options.length ? ` · ${l.options.map((o) => o.name).join(', ')}` : ''}</small></span>
                <span>{inr(l.line_total)}</span>
              </li>
            ))}
          </ul>
          {problems.map((p, i) => <div key={i} className="alert alert-warn small">{p.message} — <Link to="/cart">update cart</Link></div>)}
          <div className="sum-row"><span>{t('subtotal')}</span><span>{inr(quote?.subtotal)}</span></div>
          <div className="sum-row"><span>{t('delivery_fee')}</span><span className={quote?.first_order_free ? 'ok-text' : ''}>{quote?.delivery_fee !== undefined ? (quote.first_order_free ? t('offer_free_first') : Number(quote.delivery_fee) === 0 ? t('free') : inr(quote.delivery_fee)) : '—'}</span></div>
          {quote?.first_order_free && <p className="offer-note small">{t('offer_checkout')}</p>}
          <div className="sum-row sum-total"><span>{t('total')}</span><strong>{inr(quote?.total ?? quote?.subtotal)}</strong></div>
          {delivery && date && (
            <p className="small review-when">
              🚚 {dayLabel(date, config.today)}, {delivery.type === 'asap' ? 'as soon as possible' : options.data?.slots.find((s) => s.id === delivery.slot_id)?.label}
              {isGift && gift.recipient_name ? <><br />🎁 Gift for {gift.recipient_name}{gift.hide_price ? ' · prices hidden' : ''}</> : null}
            </p>
          )}
          {quote?.below_minimum && <p className="warn-text small">Minimum order for this area is {inr(quote.area.min_order_amount)}.</p>}
          {error && <ErrorBox message={error} />}
          <button className="btn btn-primary btn-block btn-lg" disabled={placing || missing.length > 0} onClick={place}>
            {placing ? 'Placing order…' : `${t('place_order')} · ${inr(quote?.total ?? quote?.subtotal)}`}
          </button>
          {missing.length > 0 && <p className="todo-note">⚠ Still needed: <strong>{missing.join(", ")}</strong></p>}
          <p className="muted small">Times shown in IST. You can cancel free of charge until the shop accepts your order.</p>
        </aside>
      </div>
    </div>
  );
}
