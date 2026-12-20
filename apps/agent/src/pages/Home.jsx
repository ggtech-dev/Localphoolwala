import { useEffect, useRef, useState } from 'react';
import { Button, Empty, useAction, Avatar, Badge, ErrorBox } from '@phoolwala/shared/ui.jsx';
import { chime, getPosition, useNow } from '@phoolwala/shared/hooks.js';
import { directionsUrl, MapView } from '@phoolwala/shared/map.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { money, km, qtyLabel, ago, PAYMENT } from '@phoolwala/shared/format.js';
import { useT, tr } from '@phoolwala/shared/i18n.jsx';
import { api } from '../api.js';
import UpiQr from '../components/UpiQr.jsx';
import MorningDrops from '../components/MorningDrops.jsx';

export default function Home({ feed, fix }) {
  const t = useT();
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
          <h2 style={{ margin: 0, color: 'inherit' }}>{d.is_online ? t('You are online') : t('You are offline')}</h2>
          <div className="small muted">
            {!d.is_online ? t('Go online to receive delivery requests near you')
              : fix?.error ? (
                <span className="loc-off">
                  ⚠️ {fix.error === 'denied' ? t('Location is blocked for this site — allow it in the browser (🔒 in the address bar)') : t('Location is off — turn it on to get orders')}
                  <button type="button" className="loc-retry" onClick={fix.retry}>{t('Try again')}</button>
                </span>
              ) : fix?.at ? <span className="gps"><span className="d" /> {t('Sharing location · updated {when}', { when: ago(fix.at) })}</span>
              : <span className="gps"><span className="d" /> {t('Finding your location…')}</span>}
          </div>
          {d.is_online && d.current && <div className="small" style={{ opacity: 0.9, marginTop: '.2rem' }}>{t('On a delivery — finish it to go offline')}</div>}
        </div>
        <label className="switch big-switch" title={d.is_online ? t('Go offline') : t('Go online')}>
          <input type="checkbox" checked={!!d.is_online} disabled={busy} aria-label={d.is_online ? t('Online — tap to go offline') : t('Offline — tap to go online')}
            onChange={(e) => {
              const on = e.target.checked;
              if (!on && d.current) { run(() => Promise.reject(new Error(t('Finish your current delivery before going offline')))).catch(() => {}); return; }
              run(() => toggle(on), on ? t('You are online') : t('You are offline')).catch(() => {});
            }} />
          <span />
        </label>
      </div>

      <TodayCollection t={d.today} />

      <MorningDrops />

      {d.current ? <CurrentTrip o={d.current} reload={feed.reload} /> : d.offers.length ? (
        <>
          <div className="section-title" style={{ margin: '.4rem 0 0' }}><h2>{d.offers.length > 1 ? t('New delivery requests') : t('New delivery request')}</h2></div>
          {d.offers.map((o) => <OfferCard key={o.order_id} o={o} reload={feed.reload} />)}
        </>
      ) : (
        <div className="card">
          <Empty icon={d.is_online ? '📡' : '😴'} title={d.is_online ? t('Waiting for orders…') : t('Offline')}>
            {d.is_online ? t('Stay near the flower shops. New requests ring and show here.') : t('Switch on to start earning.')}
          </Empty>
        </div>
      )}
    </div>
  );
}

function OfferCard({ o, reload }) {
  const t = useT();
  const now = useNow(500);
  const [run, busy] = useAction();
  const total = Math.max(1, (new Date(o.expires_at) - new Date(o.offered_at)) / 1000);
  const left = Math.max(0, Math.round((new Date(o.expires_at).getTime() - now) / 1000));
  useEffect(() => { if (left === 0) reload(); }, [left]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="offer">
      <div className="offer-head">
        {Number(o.agent_earning) > 0
          ? <div><div className="small" style={{ opacity: 0.85 }}>{t('You earn')}</div><div className="earn">{money(o.agent_earning)}</div></div>
          : <div><div className="small" style={{ opacity: 0.85 }}>{t('Collect')}</div><div className="earn">{money(o.cash_to_collect)}</div></div>}
        <div className="small" style={{ opacity: 0.9 }}>{t(o.item_count > 1 ? '{n} items' : '{n} item', { n: o.item_count })}<br />{t('{km} total', { km: km(Number(o.to_shop_km) + Number(o.drop_km)) })}</div>
        <div className="count" style={{ '--p': `${(left / total) * 360}deg` }}><span>{left}s</span></div>
      </div>
      <div style={{ padding: '1rem 1.1rem' }} className="stack">
        {o.pickups?.length > 1 ? (
          <>
            <div className="combo-tag">🛵 {t('Combined order · {n} shops, one drop', { n: o.pickups.length })}</div>
            {o.pickups.map((s, i) => (
              <div key={i} className="leg"><span className="ic a">{i + 1}</span><div><b>{t('Pickup')} · {s.shop_name}</b><div className="small muted">{s.shop_address}{s.landmark ? `, ${s.landmark}` : ''} · {t(s.item_count > 1 ? '{n} items' : '{n} item', { n: s.item_count })}</div></div>{i === 0 && <span className="small strong">{km(o.to_shop_km)}</span>}</div>
            ))}
          </>
        ) : <div className="leg"><span className="ic a">🌸</span><div><b>{t('Pickup')} · {o.shop_name}</b><div className="small muted">{o.shop_address}</div></div><span className="small strong">{km(o.to_shop_km)}</span></div>}
        <div className="leg"><span className="ic b">🏠</span><div><b>{t('Drop')}</b><div className="small muted">{o.drop_area}{o.drop_landmark ? `, ${o.drop_landmark}` : ''}</div></div><span className="small strong">{km(o.drop_km)}</span></div>
        <div className="cash small"><Icon name="rupee" /><div className="grow">{t('Collect from customer')} ({t(PAYMENT[o.payment_method] || '')})</div><b>{money(o.cash_to_collect)}</b></div>
        <div className="row">
          <Button variant="secondary" disabled={busy} onClick={() => run(() => api.post(`/agent/offers/${o.order_id}/decline`), t('Declined')).then(reload)}>{t('Decline')}</Button>
          <Button className="grow" size="lg" loading={busy} onClick={() => run(() => api.post(`/agent/offers/${o.order_id}/accept`), t('Order accepted — go to the shop')).then(reload, reload)}>{t('Accept order')}</Button>
        </div>
      </div>
    </div>
  );
}

function CurrentTrip({ o, reload }) {
  const t = useT();
  const [run, busy] = useAction();
  const [otp, setOtp] = useState(['', '', '', '']);
  const [via, setVia] = useState(null);           // how the customer paid: 'cash' | 'upi'
  const refs = [useRef(), useRef(), useRef(), useRef()];
  // a combined order has one pickup stop per shop and one drop; a normal order has one of each
  const g = o.group;
  const LIVE = (s) => !['cancelled', 'rejected'].includes(s);
  const stops = g ? g.parts.filter((p) => LIVE(p.status)) : [{ id: o.id, status: o.status, shop_name: o.shop_name, shop_address: o.shop_address, shop_landmark: o.shop_landmark, shop_phone: o.shop_phone, shop_lat: o.shop_lat, shop_lng: o.shop_lng, items: o.items }];
  const done = stops.filter((s) => s.status === 'picked_up').length;
  const picked = done === stops.length;
  const total = g ? g.total : o.total;
  const setDigit = (i, v) => {
    const x = v.replace(/\D/g, '').slice(-1);
    const n = [...otp]; n[i] = x; setOtp(n);
    if (x && i < 3) refs[i + 1].current?.focus();
  };

  return (
    <div className="stack">
      <div className="status-hero">
        <div className="row between"><div><div className="small" style={{ opacity: 0.85 }}>{t('Current delivery')}</div><h2>{o.order_no}</h2></div>{Number(o.agent_earning) > 0 ? <Badge tone="gold" lg>{t('Earn {amount}', { amount: money(o.agent_earning) })}</Badge> : <Badge tone="gold" lg>{t('Collect {amount}', { amount: money(total) })}</Badge>}</div>
        <p className="mt-s">{picked ? t('Ride to the customer and collect payment') : g ? t('Collect from {n} shops ({done} done), then one drop', { n: stops.length, done }) : o.status === 'ready' ? t('Flowers are packed — pick them up') : t('The shop is packing the flowers')}</p>
      </div>

      <MapView route={!g} markers={[
        ...stops.map((s) => ({ id: `shop${s.id}`, kind: 'shop', lat: s.shop_lat, lng: s.shop_lng, popup: s.shop_name })),
        { id: 'drop', kind: 'drop', lat: o.drop_lat, lng: o.drop_lng, popup: o.address.line1 },
      ]} />

      <div className="trip">
        {stops.map((s, k) => {
          const got = s.status === 'picked_up';
          return (
            <div key={s.id} className={`trip-step ${got ? 'dim' : ''}`}>
              <div className="kicker">{g ? t('Step 1 · Pick up {k} of {n}', { k: k + 1, n: stops.length }) : t('Step 1 · Pick up')}{got && <> · ✓ {t('Collected')}</>}</div>
              <div className="row top"><Avatar name={s.shop_name} square /><div className="grow"><b>{s.shop_name}</b><div className="small muted">{s.shop_address}{s.shop_landmark ? `, ${s.shop_landmark}` : ''}{s.shop_area ? ` · ${s.shop_area}` : ''}</div>{!s.shop_pin_exact && <div className="tiny" style={{ color: 'var(--gold-700)', fontWeight: 600 }}>📍 {t('Map shows the area only — call the shop for the exact place')}</div>}</div>{g && !got && <Badge tone={s.status === 'ready' ? 'green' : 'gold'}>{s.status === 'ready' ? t('Packed') : t('Packing')}</Badge>}</div>
              <div className="small" style={{ background: 'var(--fill)', borderRadius: 12, padding: '.6rem .8rem' }}>
                {s.items.map((i, n) => <div key={i.product_id ?? n}>• {qtyLabel(i.quantity, i.unit_label, i.unit_grams)} {i.product_name}</div>)}
              </div>
              {!got && (
                <div className="row">
                  <a className="btn secondary" href={directionsUrl(s.shop_lat, s.shop_lng)} target="_blank" rel="noreferrer"><Icon name="nav" size={16} /> {t('Navigate')}</a>
                  <a className="btn secondary icon" href={`tel:${s.shop_phone}`} aria-label={t('Call shop')}><Icon name="phone" /></a>
                  <Button className="grow" loading={busy} onClick={() => run(() => api.post(`/agent/orders/${s.id}/pickup`), done + 1 < stops.length ? t('Picked up — next shop') : t('Picked up — ride safe!')).then(reload)}>
                    <Icon name="box" size={16} /> {t('Picked up')}
                  </Button>
                </div>
              )}
              {!got && s.status === 'accepted' && <p className="tiny muted" style={{ margin: 0 }}>{t('The shop has not marked it packed yet — you can still pick up once you have the flowers.')}</p>}
            </div>
          );
        })}
        <div className={`trip-step ${picked ? '' : 'dim'}`}>
          <div className="kicker">{t('Step 2 · Deliver')}</div>
          <div className="row top"><Avatar name={o.address.contact_name} /><div className="grow"><b>{o.address.contact_name}</b><div className="small muted">{o.address.line1}{o.address.landmark ? `, ${o.address.landmark}` : ''}{o.address.area ? `, ${o.address.area}` : ''}, {o.address.city} {o.address.pincode}</div>{o.address.pin_exact === false && <div className="tiny" style={{ color: 'var(--gold-700)', fontWeight: 600 }}>📍 {t('Map shows the area only — call the customer for the exact house')}</div>}</div>{!picked && o.address.contact_phone && <a className="btn secondary icon" href={`tel:${o.address.contact_phone}`} aria-label={t('Call customer')} title={t('Call customer')}><Icon name="phone" /></a>}</div>
          {o.source === 'price_request' && <div className="small strong">🪔 {t('Pooja order · deliver on')} {o.scheduled_for ? new Date(`${o.scheduled_for}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}, {o.scheduled_slot}</div>}
          {o.customer_note && <div className="small"><b>{t('Note:')}</b> {o.customer_note}</div>}
          <div className="cash"><Icon name="rupee" /><div className="grow small">{t('Collect from customer')}<div className="tiny muted">{t('Customer chose {way}', { way: t(PAYMENT[o.payment_method] || o.payment_method) })}{g ? ` · ${t('all {n} shops together', { n: stops.length })}` : ''}</div></div><b>{money(total)}</b></div>
          {picked && (
            <>
              <div className="row">
                <a className="btn secondary grow" href={directionsUrl(o.drop_lat, o.drop_lng)} target="_blank" rel="noreferrer"><Icon name="nav" size={16} /> {t('Navigate')}</a>
                <a className="btn secondary grow" href={`tel:${o.address.contact_phone}`}><Icon name="phone" size={16} /> {t('Call customer')}</a>
              </div>
              <div className="label mt-s">1 · {t('How did the customer pay?')}</div>
              <div className="pay-choice" role="radiogroup" aria-label={t('How did the customer pay?')}>
                <button type="button" role="radio" aria-checked={via === 'cash'} className={via === 'cash' ? 'on' : ''} onClick={() => setVia('cash')}>
                  <span className="emo" aria-hidden>💵</span><b>{t('Cash received')}</b><span className="tiny">{t('{amount} in hand', { amount: money(total, { exact: true }) })}</span>
                </button>
                <button type="button" role="radio" aria-checked={via === 'upi'} className={via === 'upi' ? 'on' : ''} onClick={() => setVia('upi')}>
                  <span className="emo" aria-hidden>📱</span><b>{t('UPI received')}</b><span className="tiny">{t('to the city account')}</span>
                </button>
              </div>
              {via === 'upi' && <UpiQr upiId={o.city_upi_id} name={o.city_upi_name} qrUrl={o.city_upi_qr_url} amount={total} note={o.order_no} />}
              <div className="label center mt-s">2 · {t('Ask the customer for the 4-digit delivery OTP')}</div>
              <div className="otp-input">
                {otp.map((v, i) => (
                  <input key={i} ref={refs[i]} inputMode="numeric" maxLength={1} value={v} aria-label={t('OTP digit {n}', { n: i + 1 })}
                    onChange={(e) => setDigit(i, e.target.value)} onKeyDown={(e) => e.key === 'Backspace' && !v && i > 0 && refs[i - 1].current?.focus()} />
                ))}
              </div>
              <Button size="lg" block variant="success" loading={busy} disabled={!via || otp.join('').length !== 4}
                onClick={() => run(() => api.post(`/agent/orders/${o.id}/deliver`, { otp: otp.join(''), collected_via: via }),
                  deliveredToast({ ...o, total }, via)).then(reload, () => setOtp(['', '', '', '']))}>
                <Icon name="check" /> {via === 'upi' ? t('UPI received · Delivered') : via === 'cash' ? t('Cash received · Delivered') : t('Choose cash or UPI first')}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function deliveredToast(o, via) {
  const amount = money(o.total, { exact: true });
  const got = via === 'cash' ? tr('{amount} cash collected', { amount }) : tr('{amount} UPI received', { amount });
  return Number(o.agent_earning) > 0 ? tr('Delivered! {got} · you earned {earn}', { got, earn: money(o.agent_earning) }) : tr('Delivered! {got}', { got });
}

/** Today at a glance: cash and UPI counted separately, and the cash to hand over at the office */
function TodayCollection({ t: day }) {
  const t = useT();
  const earns = Number(day.earnings) > 0;
  return (
    <div className="card today-card">
      <div className="card-head"><h3>{t('Today')}</h3><span className="small muted">{t(Number(day.deliveries) === 1 ? '{n} delivery' : '{n} deliveries', { n: day.deliveries })}</span></div>
      <div className="today-split">
        <div className="tile cash-tile"><span className="emo" aria-hidden>💵</span><div className="tiny muted">{t('Cash')}</div><b>{money(day.cash_amount, { exact: true })}</b><div className="tiny">{t(Number(day.cash_orders) === 1 ? '{n} order' : '{n} orders', { n: day.cash_orders })}</div></div>
        <div className="tile upi-tile"><span className="emo" aria-hidden>📱</span><div className="tiny muted">UPI</div><b>{money(day.upi_amount, { exact: true })}</b><div className="tiny">{t(Number(day.upi_orders) === 1 ? '{n} order' : '{n} orders', { n: day.upi_orders })}</div></div>
      </div>
      <dl className="today-lines">
        <div><dt>{t('Total collected')}</dt><dd>{money(day.collected, { exact: true })}</dd></div>
        <div><dt>{t('Delivery charges in it')}</dt><dd>{money(day.delivery_fees, { exact: true })}</dd></div>
        {earns && <div><dt>{t('Your earnings')}</dt><dd>{money(day.earnings, { exact: true })}</dd></div>}
      </dl>
      <div className="handover"><Icon name="wallet" /><div className="grow"><b>{t('Cash to hand over')}</b><div className="tiny muted">{t('all cash not yet given at the city office')}</div></div><b className="amt">{money(day.cash_in_hand, { exact: true })}</b></div>
    </div>
  );
}
