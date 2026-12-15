import { useEffect, useRef, useState } from 'react';
import { Button, Empty, useAction, Avatar, Badge, ErrorBox } from '@phoolwala/shared/ui.jsx';
import { chime, getPosition, useNow } from '@phoolwala/shared/hooks.js';
import { directionsUrl, MapView } from '@phoolwala/shared/map.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { money, km, qtyLabel, ago, PAYMENT } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import UpiQr from '../components/UpiQr.jsx';
import MorningDrops from '../components/MorningDrops.jsx';

export default function Home({ feed, fix }) {
  const [run, busy] = useAction();
  const d = feed.data;
  const seen = useRef(null);

  // Ring when a new offer arrives
  useEffect(() => {
    const ids = (d?.offers || []).map((o) => o.order_id);
    if (seen.current && ids.some((id) => !seen.current.has(id))) chime();
    if (d) seen.current = new Set(ids);
  }, [d]);

  if (!d) return feed.error ? <ErrorBox error={feed.error} onRetry={feed.reload} /> : <div className="loading"><span className="spinner" /></div>;

  async function toggle(on) {
    if (on) {
      const p = await getPosition();
      await api.post('/agent/status', { online: true, lat: p.lat, lng: p.lng });
    } else {
      await api.post('/agent/status', { online: false });
    }
    feed.reload();
  }

  return (
    <div className="stack" style={{ maxWidth: 640, margin: '0 auto' }}>
      <div className={`online-toggle ${d.is_online ? 'on' : ''}`}>
        <div>
          <h2 style={{ margin: 0, color: 'inherit' }}>{d.is_online ? 'You are online' : 'You are offline'}</h2>
          <div className="small muted">
            {!d.is_online ? 'Go online to receive delivery requests near you'
              : fix?.error ? (
                <span className="loc-off">
                  ⚠️ {fix.error === 'denied' ? 'Location is blocked for this site — allow it in the browser (🔒 in the address bar)' : 'Location is off — turn it on to get orders'}
                  <button type="button" className="loc-retry" onClick={fix.retry}>Try again</button>
                </span>
              ) : fix?.at ? <span className="gps"><span className="d" /> Sharing location · updated {ago(fix.at)}</span>
              : <span className="gps"><span className="d" /> Finding your location…</span>}
          </div>
          {d.is_online && d.current && <div className="small" style={{ opacity: 0.9, marginTop: '.2rem' }}>On a delivery — finish it to go offline</div>}
        </div>
        <label className="switch big-switch" title={d.is_online ? 'Go offline' : 'Go online'}>
          <input type="checkbox" checked={!!d.is_online} disabled={busy} aria-label={d.is_online ? 'Online — tap to go offline' : 'Offline — tap to go online'}
            onChange={(e) => {
              const on = e.target.checked;
              if (!on && d.current) { run(() => Promise.reject(new Error('Finish your current delivery before going offline'))).catch(() => {}); return; }
              run(() => toggle(on), on ? 'You are online' : 'You are offline').catch(() => {});
            }} />
          <span />
        </label>
      </div>

      <TodayCollection t={d.today} />

      <MorningDrops />

      {d.current ? <CurrentTrip o={d.current} reload={feed.reload} /> : d.offers.length ? (
        <>
          <div className="section-title" style={{ margin: '.4rem 0 0' }}><h2>New delivery request{d.offers.length > 1 ? 's' : ''}</h2></div>
          {d.offers.map((o) => <OfferCard key={o.order_id} o={o} reload={feed.reload} />)}
        </>
      ) : (
        <div className="card">
          <Empty icon={d.is_online ? '📡' : '😴'} title={d.is_online ? 'Waiting for orders…' : 'Offline'}>
            {d.is_online ? 'Stay near the flower shops. New requests ring and show here.' : 'Switch on to start earning.'}
          </Empty>
        </div>
      )}
    </div>
  );
}

function OfferCard({ o, reload }) {
  const now = useNow(500);
  const [run, busy] = useAction();
  const total = Math.max(1, (new Date(o.expires_at) - new Date(o.offered_at)) / 1000);
  const left = Math.max(0, Math.round((new Date(o.expires_at).getTime() - now) / 1000));
  useEffect(() => { if (left === 0) reload(); }, [left]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="offer">
      <div className="offer-head">
        {Number(o.agent_earning) > 0
          ? <div><div className="small" style={{ opacity: 0.85 }}>You earn</div><div className="earn">{money(o.agent_earning)}</div></div>
          : <div><div className="small" style={{ opacity: 0.85 }}>Collect</div><div className="earn">{money(o.cash_to_collect)}</div></div>}
        <div className="small" style={{ opacity: 0.9 }}>{o.item_count} item{o.item_count > 1 ? 's' : ''}<br />{km(Number(o.to_shop_km) + Number(o.drop_km))} total</div>
        <div className="count" style={{ '--p': `${(left / total) * 360}deg` }}><span>{left}s</span></div>
      </div>
      <div style={{ padding: '1rem 1.1rem' }} className="stack">
        <div className="leg"><span className="ic a">🌸</span><div><b>Pickup · {o.shop_name}</b><div className="small muted">{o.shop_address}</div></div><span className="small strong">{km(o.to_shop_km)}</span></div>
        <div className="leg"><span className="ic b">🏠</span><div><b>Drop</b><div className="small muted">{o.drop_area}{o.drop_landmark ? `, ${o.drop_landmark}` : ''}</div></div><span className="small strong">{km(o.drop_km)}</span></div>
        <div className="cash small"><Icon name="rupee" /><div className="grow">Collect from customer ({PAYMENT[o.payment_method]})</div><b>{money(o.cash_to_collect)}</b></div>
        <div className="row">
          <Button variant="secondary" disabled={busy} onClick={() => run(() => api.post(`/agent/offers/${o.order_id}/decline`), 'Declined').then(reload)}>Decline</Button>
          <Button className="grow" size="lg" loading={busy} onClick={() => run(() => api.post(`/agent/offers/${o.order_id}/accept`), 'Order accepted — go to the shop').then(reload, reload)}>Accept order</Button>
        </div>
      </div>
    </div>
  );
}

function CurrentTrip({ o, reload }) {
  const [run, busy] = useAction();
  const [otp, setOtp] = useState(['', '', '', '']);
  const [via, setVia] = useState(null);           // how the customer paid: 'cash' | 'upi'
  const refs = [useRef(), useRef(), useRef(), useRef()];
  const picked = o.status === 'picked_up';
  const setDigit = (i, v) => {
    const x = v.replace(/\D/g, '').slice(-1);
    const n = [...otp]; n[i] = x; setOtp(n);
    if (x && i < 3) refs[i + 1].current?.focus();
  };

  return (
    <div className="stack">
      <div className="status-hero">
        <div className="row between"><div><div className="small" style={{ opacity: 0.85 }}>Current delivery</div><h2>{o.order_no}</h2></div>{Number(o.agent_earning) > 0 ? <Badge tone="gold" lg>Earn {money(o.agent_earning)}</Badge> : <Badge tone="gold" lg>Collect {money(o.total)}</Badge>}</div>
        <p className="mt-s">{picked ? 'Ride to the customer and collect payment' : o.status === 'ready' ? 'Flowers are packed — pick them up' : 'The shop is packing the flowers'}</p>
      </div>

      <MapView route markers={[
        { id: 'shop', kind: 'shop', lat: o.shop_lat, lng: o.shop_lng, popup: o.shop_name },
        { id: 'drop', kind: 'drop', lat: o.drop_lat, lng: o.drop_lng, popup: o.address.line1 },
      ]} />

      <div className="trip">
        <div className={`trip-step ${picked ? 'dim' : ''}`}>
          <div className="kicker">Step 1 · Pick up</div>
          <div className="row top"><Avatar name={o.shop_name} square /><div className="grow"><b>{o.shop_name}</b><div className="small muted">{o.shop_address}{o.shop_landmark ? `, ${o.shop_landmark}` : ''}</div></div></div>
          <div className="small" style={{ background: 'var(--fill)', borderRadius: 12, padding: '.6rem .8rem' }}>
            {o.items.map((i) => <div key={i.product_id}>• {qtyLabel(i.quantity, i.unit_label, i.unit_grams)} {i.product_name}</div>)}
          </div>
          {!picked && (
            <div className="row">
              <a className="btn secondary" href={directionsUrl(o.shop_lat, o.shop_lng)} target="_blank" rel="noreferrer"><Icon name="nav" size={16} /> Navigate</a>
              <a className="btn secondary icon" href={`tel:${o.shop_phone}`} aria-label="Call shop"><Icon name="phone" /></a>
              <Button className="grow" loading={busy} onClick={() => run(() => api.post(`/agent/orders/${o.id}/pickup`), 'Picked up — ride safe!').then(reload)}>
                <Icon name="box" size={16} /> Picked up
              </Button>
            </div>
          )}
          {!picked && o.status === 'accepted' && <p className="tiny muted" style={{ margin: 0 }}>The shop has not marked it packed yet — you can still pick up once you have the flowers.</p>}
        </div>
        <div className={`trip-step ${picked ? '' : 'dim'}`}>
          <div className="kicker">Step 2 · Deliver</div>
          <div className="row top"><Avatar name={o.address.contact_name} /><div className="grow"><b>{o.address.contact_name}</b><div className="small muted">{o.address.line1}{o.address.landmark ? `, ${o.address.landmark}` : ''}, {o.address.city} {o.address.pincode}</div></div></div>
          {o.source === 'price_request' && <div className="small strong">🪔 Pooja order · deliver on {o.scheduled_for ? new Date(`${o.scheduled_for}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}, {o.scheduled_slot}</div>}
          {o.customer_note && <div className="small"><b>Note:</b> {o.customer_note}</div>}
          <div className="cash"><Icon name="rupee" /><div className="grow small">Collect from customer<div className="tiny muted">Customer chose {PAYMENT[o.payment_method] || o.payment_method}</div></div><b>{money(o.total)}</b></div>
          {picked && (
            <>
              <div className="row">
                <a className="btn secondary grow" href={directionsUrl(o.drop_lat, o.drop_lng)} target="_blank" rel="noreferrer"><Icon name="nav" size={16} /> Navigate</a>
                <a className="btn secondary grow" href={`tel:${o.address.contact_phone}`}><Icon name="phone" size={16} /> Call customer</a>
              </div>
              <div className="label mt-s">1 · How did the customer pay?</div>
              <div className="pay-choice" role="radiogroup" aria-label="How did the customer pay?">
                <button type="button" role="radio" aria-checked={via === 'cash'} className={via === 'cash' ? 'on' : ''} onClick={() => setVia('cash')}>
                  <span className="emo" aria-hidden>💵</span><b>Cash received</b><span className="tiny">{money(o.total, { exact: true })} in hand</span>
                </button>
                <button type="button" role="radio" aria-checked={via === 'upi'} className={via === 'upi' ? 'on' : ''} onClick={() => setVia('upi')}>
                  <span className="emo" aria-hidden>📱</span><b>UPI received</b><span className="tiny">to the city account</span>
                </button>
              </div>
              {via === 'upi' && <UpiQr upiId={o.city_upi_id} name={o.city_upi_name} amount={o.total} note={o.order_no} />}
              <div className="label center mt-s">2 · Ask the customer for the 4-digit delivery OTP</div>
              <div className="otp-input">
                {otp.map((v, i) => (
                  <input key={i} ref={refs[i]} inputMode="numeric" maxLength={1} value={v} aria-label={`OTP digit ${i + 1}`}
                    onChange={(e) => setDigit(i, e.target.value)} onKeyDown={(e) => e.key === 'Backspace' && !v && i > 0 && refs[i - 1].current?.focus()} />
                ))}
              </div>
              <Button size="lg" block variant="success" loading={busy} disabled={!via || otp.join('').length !== 4}
                onClick={() => run(() => api.post(`/agent/orders/${o.id}/deliver`, { otp: otp.join(''), collected_via: via }),
                  deliveredToast(o, via)).then(reload, () => setOtp(['', '', '', '']))}>
                <Icon name="check" /> {via === 'upi' ? 'UPI received · Delivered' : via === 'cash' ? 'Cash received · Delivered' : 'Choose cash or UPI first'}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function deliveredToast(o, via) {
  const got = via === 'cash' ? `${money(o.total, { exact: true })} cash collected` : `${money(o.total, { exact: true })} UPI received`;
  return Number(o.agent_earning) > 0 ? `Delivered! ${got} · you earned ${money(o.agent_earning)}` : `Delivered! ${got}`;
}

/** Today at a glance: cash and UPI counted separately, and the cash to hand over at the office */
function TodayCollection({ t }) {
  const earns = Number(t.earnings) > 0;
  return (
    <div className="card today-card">
      <div className="card-head"><h3>Today</h3><span className="small muted">{t.deliveries} deliver{Number(t.deliveries) === 1 ? 'y' : 'ies'}</span></div>
      <div className="today-split">
        <div className="tile cash-tile"><span className="emo" aria-hidden>💵</span><div className="tiny muted">Cash</div><b>{money(t.cash_amount, { exact: true })}</b><div className="tiny">{t.cash_orders} order{Number(t.cash_orders) === 1 ? '' : 's'}</div></div>
        <div className="tile upi-tile"><span className="emo" aria-hidden>📱</span><div className="tiny muted">UPI</div><b>{money(t.upi_amount, { exact: true })}</b><div className="tiny">{t.upi_orders} order{Number(t.upi_orders) === 1 ? '' : 's'}</div></div>
      </div>
      <dl className="today-lines">
        <div><dt>Total collected</dt><dd>{money(t.collected, { exact: true })}</dd></div>
        <div><dt>Delivery charges in it</dt><dd>{money(t.delivery_fees, { exact: true })}</dd></div>
        {earns && <div><dt>Your earnings</dt><dd>{money(t.earnings, { exact: true })}</dd></div>}
      </dl>
      <div className="handover"><Icon name="wallet" /><div className="grow"><b>Cash to hand over</b><div className="tiny muted">all cash not yet given at the city office</div></div><b className="amt">{money(t.cash_in_hand, { exact: true })}</b></div>
    </div>
  );
}
