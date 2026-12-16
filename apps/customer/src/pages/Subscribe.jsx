import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { useData } from '@phoolwala/shared/hooks.js';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { Modal, useToast } from '@phoolwala/shared/ui.jsx';
import { fmtDateTime, todayIST } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { useStore, locQuery } from '../store.jsx';
import { AddressForm } from '../components/AddressForm.jsx';
import { inr, ProductImage, Spinner, BackBtn } from '../site/components.jsx';
import { qtyText } from './PoojaPrice.jsx';

/*
 * Daily pooja flowers — monthly subscription.
 * Choose a pack (or your own flowers), the days, a morning time, 1 or 3 months → send a request (no payment yet).
 * The LocalPhoolwala city team calls if asked and sends the price → pay by UPI (type the UTR) or give cash →
 * the team activates → fresh flowers every chosen morning. Skip a day until 8 pm the evening before;
 * every skipped day is added at the end.
 */

const TX = {
  ad_kicker: ['NEW · Monthly plan', 'కొత్తది · నెలవారీ ప్లాన్'],
  ad_title: ['Daily pooja flowers at your door, every morning', 'ప్రతి ఉదయం పూజ పూలు మీ ఇంటికే'],
  ad_sub: ['Small, medium or large pack — or choose your own. Skip any day, it is added at the end.', 'చిన్న, మధ్యస్థ, పెద్ద ప్యాక్ — లేదా మీకు నచ్చిన పూలు. ఏ రోజైనా వద్దంటే, ఆ రోజు చివర్లో కలుపుతాం.'],
  ad_from: [(a) => `from ${a} / month`, (a) => `నెలకు ${a} నుండి`],
  ad_cta: ['Subscribe →', 'సబ్‌స్క్రైబ్ →'],
  my_kicker: ['Your daily flowers', 'మీ రోజువారీ పూలు'],
  my_next: [(d, t) => `Next flowers: ${d}, ${t}`, (d, t) => `తర్వాతి పూలు: ${d}, ${t}`],
  my_left: [(n) => `${n} mornings left · skip any day until 8 pm the evening before`, (n) => `${n} ఉదయాలు మిగిలాయి · ముందు రోజు రాత్రి 8 లోపు ఏ రోజైనా ఆపవచ్చు`],
  my_open: ['See my plan →', 'నా ప్లాన్ చూడండి →'],
  my_ending: [(d) => `Your plan ends on ${d}`, (d) => `మీ ప్లాన్ ${d}తో ముగుస్తుంది`],
  my_ending_sub: ['Renew now so the flowers keep coming without a break', 'పూలు ఆగకుండా రావాలంటే ఇప్పుడే రిన్యూ చేయండి'],
  my_renew: ['Renew →', 'రిన్యూ →'],
  my_pay: [(a) => `Our price: ${a} — pay by UPI or cash to start`, (a) => `మా ధర: ${a} — మొదలుపెట్టడానికి UPI లేదా క్యాష్‌తో కట్టండి`],
  my_pay_btn: ['Pay →', 'కట్టండి →'],
  my_waiting: ['We will update you here', 'ఇక్కడే మీకు తెలియజేస్తాం'],
  page_title: ['🌼 Daily pooja flowers', '🌼 రోజువారీ పూజ పూలు'],
  page_sub: ['Fresh flowers at your door every morning before pooja. Pay once for the month — no daily orders.', 'ప్రతి ఉదయం పూజకు ముందే తాజా పూలు మీ ఇంటికి. నెలకు ఒక్కసారి కడితే చాలు — రోజూ ఆర్డర్ చేయనవసరం లేదు.'],
  how: [
    ['Choose your flowers, days and time, and send the request — no payment now.', 'పూలు, రోజులు, సమయం ఎంచుకుని రిక్వెస్ట్ పంపండి — ఇప్పుడు డబ్బు కట్టనవసరం లేదు.'],
    ['Our team calls you if you like and sends the price for the whole period.', 'కావాలంటే మా టీమ్ మీకు కాల్ చేసి, మొత్తం కాలానికి ధర పంపుతుంది.'],
    ['Pay by UPI (scan the QR) or give cash to our team.', 'UPI ద్వారా (QR స్కాన్ చేసి) కట్టండి లేదా మా టీమ్‌కి క్యాష్ ఇవ్వండి.'],
    ['We start: flowers every chosen morning. Skip a day until 8 pm the evening before — it is added at the end.', 'మొదలు: ఎంచుకున్న ప్రతి ఉదయం పూలు. ముందు రోజు రాత్రి 8 లోపు ఏ రోజైనా ఆపవచ్చు — ఆ రోజు చివర్లో కలుపుతాం.'],
  ],
  s_flowers: ['Your daily flowers', 'మీ రోజువారీ పూలు'],
  per_morning: [(a) => `about ${a} a morning`, (a) => `ఉదయానికి సుమారు ${a}`],
  own: ['✍️ Choose my own flowers', '✍️ నా పూలు నేనే ఎంచుకుంటా'],
  own_sub: ['Pick any pooja flowers and leaves, as much as you need each morning', 'కావలసిన పూజ పూలు, ఆకులు, ఎంత కావాలో అంత'],
  own_empty: ['Tap flowers below to add them.', 'కింద పూలను నొక్కి జోడించండి.'],
  add_more: ['Add flowers', 'పూలు జోడించండి'],
  s_days: ['Which days?', 'ఏ రోజులు?'],
  every_day: ['Every day', 'ప్రతి రోజు'],
  mon_sat: ['Mon – Sat', 'సోమ – శని'],
  fridays: ['Fri & Sun', 'శుక్ర & ఆది'],
  s_time: ['Morning delivery time', 'ఉదయం డెలివరీ సమయం'],
  s_period: ['For how long?', 'ఎంత కాలం?'],
  m1: ['1 month', '1 నెల'],
  m3: ['3 months', '3 నెలలు'],
  save5: ['save 5 %', '5 % తగ్గింపు'],
  s_start: ['Start from', 'ఎప్పటి నుండి'],
  tomorrow: ['Tomorrow', 'రేపు'],
  s_where: ['Where', 'ఎక్కడ'],
  new_address: ['+ New address', '+ కొత్త అడ్రస్'],
  no_service: ['We do not deliver here yet', 'ఇక్కడ ఇంకా డెలివరీ లేదు'],
  call_me: ['📞 Please call me before you send the price', '📞 ధర పంపే ముందు నాకు కాల్ చేయండి'],
  note: ['Note for our team', 'మా టీమ్‌కి నోట్'],
  note_ph: ['e.g. Leave at the gate, more jasmine on Fridays', 'ఉదా: గేటు దగ్గర పెట్టండి, శుక్రవారం మల్లెలు ఎక్కువ'],
  est_title: ['Estimated price', 'అంచనా ధర'],
  est_line: [(n, d) => `${n} mornings · ${d}`, (n, d) => `${n} ఉదయాలు · ${d}`],
  est_note: ['Our team confirms the final price. You pay only after you agree.', 'చివరి ధర మా టీమ్ చెబుతుంది. మీరు ఒప్పుకున్న తర్వాతే కట్టాలి.'],
  send: ['📨 Send my request', '📨 నా రిక్వెస్ట్ పంపండి'],
  sending: ['Sending…', 'పంపుతున్నాం…'],
  still_needed: ['⚠ Still needed:', '⚠ ఇంకా కావాలి:'],
  m_sign_in: ['sign in', 'సైన్ ఇన్'],
  m_flowers: ['at least one flower', 'కనీసం ఒక పువ్వు'],
  m_days: ['at least one day', 'కనీసం ఒక రోజు'],
  m_slot: ['a time', 'సమయం'],
  m_address: ['the address', 'అడ్రస్'],
  sign_in_send: ['Sign in to send your request', 'రిక్వెస్ట్ పంపడానికి సైన్ ఇన్ చేయండి'],
  sign_in: ['Sign in', 'సైన్ ఇన్'],
  t_sent: ['Sent! Our team will send you the price.', 'పంపాం! మా టీమ్ మీకు ధర పంపుతుంది.'],
  // status page
  my_orders: ['My orders', 'నా ఆర్డర్లు'],
  st_requested: ['Waiting for our price', 'మా ధర కోసం వేచి ఉంది'],
  st_quoted: ['Price ready — please pay', 'ధర రెడీ — దయచేసి కట్టండి'],
  st_payment_review: ['Checking your payment', 'మీ పేమెంట్ చూస్తున్నాం'],
  st_active: ['Active', 'యాక్టివ్'],
  st_completed: ['Finished', 'పూర్తయింది'],
  st_cancelled: ['Cancelled', 'క్యాన్సిల్ అయింది'],
  st_declined: ['We could not take it', 'మేము తీసుకోలేకపోయాం'],
  st_stopped: ['Stopped', 'ఆపేశాం'],
  step1: ['Request', 'రిక్వెస్ట్'],
  step2: ['Price', 'ధర'],
  step3: ['Payment', 'పేమెంట్'],
  step4: ['Flowers start', 'పూలు మొదలు'],
  wait_price: ['⏳ We have your request. Our team is checking with local shops and will send the price here — usually the same day.', '⏳ మీ రిక్వెస్ట్ అందింది. మా టీమ్ లోకల్ షాపులతో మాట్లాడి ధర ఇక్కడే పంపుతుంది — సాధారణంగా అదే రోజు.'],
  will_call: ['📞 We will call you before sending the price.', '📞 ధర పంపే ముందు మేము మీకు కాల్ చేస్తాం.'],
  called: [(t) => `📞 Our team called you · ${t}`, (t) => `📞 మా టీమ్ కాల్ చేసింది · ${t}`],
  ask_call: ['📞 Ask our team to call me', '📞 నాకు కాల్ చేయమనండి'],
  t_call: ['We will call you soon', 'త్వరలో మీకు కాల్ చేస్తాం'],
  price_for: [(m, n) => `Price for ${m} · ${n} mornings`, (m, n) => `${m} ధర · ${n} ఉదయాలు`],
  months_n: [(m) => (m === 3 ? '3 months' : '1 month'), (m) => (m === 3 ? '3 నెలలు' : '1 నెల')],
  each_morning: [(a) => `about ${a} a morning, delivered`, (a) => `ఉదయానికి సుమారు ${a}, డెలివరీతో`],
  pay_upi: ['Pay by UPI', 'UPI ద్వారా కట్టండి'],
  scan: ['Scan with any UPI app (PhonePe, Google Pay, Paytm…)', 'ఏదైనా UPI యాప్‌తో స్కాన్ చేయండి (PhonePe, Google Pay, Paytm…)'],
  open_upi: ['Open my UPI app', 'నా UPI యాప్ తెరవండి'],
  utr: ['UPI transaction number (UTR, 12 digits)', 'UPI ట్రాన్సాక్షన్ నంబర్ (UTR, 12 అంకెలు)'],
  paid_btn: ['✅ I have paid', '✅ నేను కట్టాను'],
  or: ['or', 'లేదా'],
  pay_cash: ['💵 I will give cash to your team', '💵 మీ టీమ్‌కి క్యాష్ ఇస్తాను'],
  cash_note: ['Our team will call you and collect the cash. Flowers start after that.', 'మా టీమ్ కాల్ చేసి క్యాష్ తీసుకుంటుంది. ఆ తర్వాత పూలు మొదలవుతాయి.'],
  no_upi: ['Our UPI QR is not set up yet — please choose cash, our team will call you.', 'మా UPI QR ఇంకా సెట్ కాలేదు — క్యాష్ ఎంచుకోండి, మా టీమ్ కాల్ చేస్తుంది.'],
  checking: [(m, r) => (m === 'upi' ? `⏳ We are checking your UPI payment (UTR ${r}). Your flowers start as soon as our team confirms it.` : '⏳ Our team will collect the cash and start your flowers.'),
    (m, r) => (m === 'upi' ? `⏳ మీ UPI పేమెంట్ (UTR ${r}) చూస్తున్నాం. మా టీమ్ నిర్ధారించగానే పూలు మొదలవుతాయి.` : '⏳ మా టీమ్ క్యాష్ తీసుకుని పూలు మొదలుపెడుతుంది.')],
  t_paid: ['Thank you! We are checking your payment.', 'ధన్యవాదాలు! మీ పేమెంట్ చూస్తున్నాం.'],
  next: ['Next flowers', 'తర్వాతి పూలు'],
  left: ['Mornings left', 'మిగిలిన ఉదయాలు'],
  delivered: ['Delivered', 'డెలివర్ అయ్యాయి'],
  ends: ['Last day', 'చివరి రోజు'],
  by: [(s, a) => `Made by ${s}${a ? ` · brought by ${a}` : ''}`, (s, a) => `${s} సిద్ధం చేస్తుంది${a ? ` · ${a} తెస్తారు` : ''}`],
  cal: ['Your mornings', 'మీ ఉదయాలు'],
  cal_hint: ['Tap a day to skip it (until 8 pm the evening before). Skipped days are added at the end.', 'ఆపాలనుకున్న రోజును నొక్కండి (ముందు రోజు రాత్రి 8 లోపు). ఆపిన రోజులు చివర్లో కలుపుతాం.'],
  skip_q: [(d) => `Skip ${d}? One more morning is added at the end.`, (d) => `${d} ఆపాలా? చివర్లో ఒక ఉదయం కలుపుతాం.`],
  unskip_q: [(d) => `Get flowers on ${d} again?`, (d) => `${d} మళ్లీ పూలు కావాలా?`],
  t_skipped: ['Skipped — added at the end', 'ఆపాం — చివర్లో కలిపాం'],
  t_unskipped: ['Back on', 'మళ్లీ పెట్టాం'],
  d_planned: ['coming', 'వస్తుంది'], d_packed: ['packed', 'ప్యాక్ అయింది'], d_delivered: ['delivered', 'వచ్చింది'],
  d_skipped: ['skipped', 'ఆపారు'], d_missed: ['missed', 'రాలేదు'], d_cancelled: ['stopped', 'ఆపేశాం'],
  plan: ['Your plan', 'మీ ప్లాన్'],
  n_flowers: [(k) => `${k} kinds of flowers`, (k) => `${k} రకాల పూలు`],
  renew: ['🔁 Renew for the next month', '🔁 తర్వాతి నెలకు రిన్యూ చేయండి'],
  renew3: ['🔁 Renew for 3 months (save 5 %)', '🔁 3 నెలలకు రిన్యూ (5 % తగ్గింపు)'],
  renewed: ['Renewal sent', 'రిన్యూ రిక్వెస్ట్ పంపాం'],
  see_renewal: ['See the renewal →', 'రిన్యూవల్ చూడండి →'],
  refund: [(a) => `Money back: ${a}`, (a) => `తిరిగి ఇచ్చిన డబ్బు: ${a}`],
  new_req: ['Start a new plan', 'కొత్త ప్లాన్ మొదలుపెట్టండి'],
  cancel_q: ['Cancel this request?', 'ఈ రిక్వెస్ట్ క్యాన్సిల్ చేయాలా?'],
  cancel: ['Cancel request', 'రిక్వెస్ట్ క్యాన్సిల్ చేయండి'],
  t_cancelled: ['Request cancelled', 'రిక్వెస్ట్ క్యాన్సిల్ అయింది'],
  list_title: ['🌼 Daily flower plans', '🌼 రోజువారీ పూల ప్లాన్‌లు'],
  team_says: ['🌼 LocalPhoolwala team', '🌼 LocalPhoolwala టీమ్'],
};

const DOW = [[1, 'Mon', 'సోమ'], [2, 'Tue', 'మంగళ'], [3, 'Wed', 'బుధ'], [4, 'Thu', 'గురు'], [5, 'Fri', 'శుక్ర'], [6, 'Sat', 'శని'], [7, 'Sun', 'ఆది']];
export const SUB_STATUS = {
  requested: 'wait', quoted: 'you', payment_review: 'wait', active: 'done', completed: 'off', cancelled: 'off', declined: 'off', stopped: 'off',
};

export function useSubTx() {
  const { lang } = useStore();
  const i = lang === 'te' ? 1 : 0;
  const tx = (key, ...args) => { const v = TX[key][i]; return typeof v === 'function' ? v(...args) : v; };
  tx.te = i === 1;
  tx.i = i;
  return tx;
}

const ymd = (d) => String(d).slice(0, 10);
/** 1 = Monday … 7 = Sunday */
const isoDow = (d) => new Date(`${ymd(d)}T00:00:00Z`).getUTCDay() || 7;
const addDays = (d, n) => new Date(Date.parse(`${ymd(d)}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dayText = (d, te) => new Date(`${ymd(d)}T00:00:00+05:30`).toLocaleDateString(te ? 'te-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
/** Same count as the database: the chosen weekdays in 30 (or 90) days from the start */
function countDays(start, dows, months) {
  let n = 0;
  for (let i = 0; i < 30 * months; i++) if (dows.includes(isoDow(addDays(start, i)))) n++;
  return n;
}
const estimate = (dayPrice, n, months) => Math.round((dayPrice * n * (months === 3 ? 0.95 : 1)) / 10) * 10;
const daysText = (dows, tx) => (dows.length === 7 ? tx('every_day') : dows.map((d) => DOW[d - 1][tx.te ? 2 : 1]).join(', '));

// ---------------------------------------------------------------------------
// The advert (home page, Daily Pooja category)
// ---------------------------------------------------------------------------
export function SubscribeAd({ compact = false, smart = false }) {
  const { location } = useStore();
  const { user } = useSession();
  const tx = useSubTx();
  // smart (home page): a customer who already has a plan sees THEIR plan instead of the advert
  const mine = useData(() => (smart && user ? api.get('/customer/subscriptions') : Promise.resolve([])), [smart, user?.id]);
  const plan = pickPlan(mine.data || []);
  const packs = useData(() => api.get(`/public/subscription-packs?${locQuery(location)}`), [location?.lat, location?.lng]);
  const from = packs.data?.from_month;
  const imgs = (packs.data?.packs || []).flatMap((p) => p.items).filter((i) => i.image_url)
    .filter((i, k, a) => a.findIndex((x) => x.product_id === i.product_id) === k).slice(0, 4);
  if (plan) return <MyPlanCard s={plan} />;
  return (
    <Link to="/subscribe" className={`sub-ad ${compact ? 'sub-ad-compact' : ''}`}>
      <span className="sub-ad-media" aria-hidden="true">
        {imgs.length ? imgs.map((i) => <img key={i.product_id} src={i.image_url} alt="" />) : <span className="sub-ad-icon">🌼</span>}
      </span>
      <span className="sub-ad-text">
        <span className="sub-ad-kicker">{tx('ad_kicker')}</span>
        <strong>{tx('ad_title')}</strong>
        {!compact && <span className="sub-ad-sub">{tx('ad_sub')}</span>}
        {from ? <span className="sub-ad-from">{tx('ad_from', inr(from))}</span> : null}
      </span>
      <span className="sub-ad-cta">{tx('ad_cta')}</span>
    </Link>
  );
}

/** Home page top: the monthly plan as a big action card (the customer's own plan when they have one) */
export function SubscribeActionCard() {
  const { location, lang } = useStore();
  const { user } = useSession();
  const tx = useSubTx();
  const mine = useData(() => (user ? api.get('/customer/subscriptions') : Promise.resolve([])), [user?.id]);
  const plan = pickPlan(mine.data || []);
  const packs = useData(() => api.get(`/public/subscription-packs?${locQuery(location)}`), [location?.lat, location?.lng]);
  const from = packs.data?.from_month;
  const imgs = (packs.data?.packs || []).flatMap((p) => p.items).filter((i) => i.image_url)
    .filter((i, k, a) => a.findIndex((x) => x.product_id === i.product_id) === k).slice(0, 3).map((i) => i.image_url);
  return (
    <Link to={plan ? `/subscriptions/${plan.id}` : '/subscribe'} className="act-card act-sub">
      <span className="act-tag">{plan ? tx('ad_kicker').split('·').pop().trim() : tx('ad_kicker')}</span>
      <ActPhotos imgs={imgs} />
      <strong className="act-title">{tx('ad_title')}</strong>
      <span className="act-sub-line">{from ? tx('ad_from', inr(from)) : tx('ad_sub')}</span>
      <span className="act-btns"><span className="act-btn">{plan ? (lang === 'te' ? 'నా ప్లాన్ చూడండి' : 'See my plan') : tx('ad_cta').replace(' →', '')}</span></span>
    </Link>
  );
}

/** Round photos on the right of a home action card (a small festive display) */
export function ActPhotos({ imgs }) {
  if (!imgs?.length) return null;
  return <span className="act-photos" aria-hidden="true">{imgs.slice(0, 3).map((src, i) => <img key={src} className={`ap ap-${i}`} src={src} alt="" />)}</span>;
}

/** Middle of the home page: the customer's own plan card, or nothing (the advert is already at the top) */
export function MyPlanOnly() {
  const { user } = useSession();
  const mine = useData(() => (user ? api.get('/customer/subscriptions') : Promise.resolve([])), [user?.id]);
  const plan = pickPlan(mine.data || []);
  return plan ? <MyPlanCard s={plan} /> : null;
}

/** The plan to show on the home page: active first (ending soon → renew), then one waiting on the customer or the team */
function pickPlan(list) {
  const active = list.find((x) => x.status === 'active');
  if (active) return active;
  return list.find((x) => x.status === 'quoted') || list.find((x) => ['payment_review', 'requested'].includes(x.status)) || null;
}

function MyPlanCard({ s }) {
  const tx = useSubTx();
  const ending = s.status === 'active' && s.end_date && ymd(s.end_date) <= addDays(todayIST(), 5);
  let title; let sub; let cta; let tone = '';
  if (s.status === 'active' && ending) {
    title = tx('my_ending', dayText(s.end_date, tx.te)); sub = tx('my_ending_sub'); cta = tx('my_renew'); tone = 'warn';
  } else if (s.status === 'active') {
    title = s.next_day ? tx('my_next', dayText(s.next_day, tx.te), s.time_slot) : tx('st_active');
    sub = tx('my_left', s.left_count); cta = tx('my_open');
  } else if (s.status === 'quoted') {
    title = tx('st_quoted'); sub = s.price ? tx('my_pay', inr(s.price)) : ''; cta = tx('my_pay_btn'); tone = 'warn';
  } else {
    title = tx(`st_${s.status}`); sub = tx('my_waiting'); cta = tx('my_open');
  }
  return (
    <Link to={`/subscriptions/${s.id}`} className={`sub-ad sub-mine ${tone}`}>
      <span className="sub-ad-media" aria-hidden="true"><span className="sub-ad-icon">{s.icon || '🌼'}</span></span>
      <span className="sub-ad-text">
        <span className="sub-ad-kicker">{tx('my_kicker')} · {s.title}</span>
        <strong>{title}</strong>
        {sub && <span className="sub-ad-sub-keep">{sub}</span>}
      </span>
      <span className="sub-ad-cta">{cta}</span>
    </Link>
  );
}

// ---------------------------------------------------------------------------
// Choose and send
// ---------------------------------------------------------------------------
export function SubscribePage() {
  const { user } = useSession();
  const { nameOf, location } = useStore();
  const tx = useSubTx();
  const toast = useToast();
  const nav = useNavigate();
  const data = useData(() => api.get(`/public/subscription-packs?${locQuery(location)}`), [location?.lat, location?.lng]);
  const addrs = useData(() => (user ? api.get('/customer/addresses') : Promise.resolve([])), [user?.id]);

  const [packId, setPackId] = useState(null);          // a pack id, or 'own'
  const [own, setOwn] = useState([]);                  // [{ product, quantity }]
  const [dows, setDows] = useState([1, 2, 3, 4, 5, 6, 7]);
  const [slot, setSlot] = useState(null);
  const [months, setMonths] = useState(1);
  const [start, setStart] = useState(todayIST(1));
  const [addressId, setAddressId] = useState(null);
  const [callMe, setCallMe] = useState(false);
  const [note, setNote] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (packId === null && data.data?.packs.length) setPackId(data.data.packs[Math.min(1, data.data.packs.length - 1)].id);
    if (!slot && data.data?.slots.length) setSlot(data.data.slots[0]);
  }, [data.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const list = addrs.data || [];
    if (!addressId && list.length) setAddressId((list.find((a) => a.serviceable_city) || list[0]).id);
  }, [addrs.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const priceOf = useMemo(() => Object.fromEntries((data.data?.products || []).map((p) => [p.id, Number(p.price)])), [data.data]);
  if (!data.data) return <div className="lp"><div className="container page"><Spinner /></div></div>;
  const { packs, products, slots } = data.data;
  const pack = packs.find((p) => p.id === packId);
  const items = packId === 'own'
    ? own.filter((l) => l.quantity > 0).map((l) => ({ product_id: l.product.id, quantity: l.quantity }))
    : (pack?.items || []).map((i) => ({ product_id: i.product_id, quantity: i.quantity }));
  const dayPrice = packId === 'own' ? items.reduce((t, i) => t + (priceOf[i.product_id] || 0) * i.quantity, 0) : Number(pack?.day_price || 0);
  const n = dows.length ? countDays(start, dows, months) : 0;
  const est = estimate(dayPrice, n, months);
  const addr = (addrs.data || []).find((a) => a.id === addressId);
  const starts = Array.from({ length: 14 }, (_, i) => todayIST(i + 1));
  const toggleDow = (d) => setDows((ds) => (ds.includes(d) ? ds.filter((x) => x !== d) : [...ds, d].sort()));
  const inOwn = new Set(own.map((l) => l.product.id));

  const missing = [];
  if (!user) missing.push(tx('m_sign_in'));
  if (!items.length) missing.push(tx('m_flowers'));
  if (!dows.length) missing.push(tx('m_days'));
  if (!slot) missing.push(tx('m_slot'));
  if (user && (!addr || !addr.serviceable_city)) missing.push(tx('m_address'));

  const send = async () => {
    setError(null);
    setBusy(true);
    try {
      const r = await api.post('/customer/subscriptions', {
        pack_id: packId === 'own' ? null : packId, title: packId === 'own' ? null : pack.name,
        items, days_of_week: dows, time_slot: slot, months, start_date: start, address_id: addressId, call_me: callMe, note: note.trim() || null,
      });
      toast(tx('t_sent'), 'success');
      nav(`/subscriptions/${r.id}`, { replace: true });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="lp">
        <div className="container page sub-page">
          <nav className="crumbs" aria-label="Breadcrumb"><BackBtn to="/" /><Link to="/category/daily-pooja">Daily Pooja</Link> › <span>{tx('page_title').replace('🌼 ', '')}</span></nav>
          <div className="page-head">
            <h1>{tx('page_title')}</h1>
            <p className="muted">{tx('page_sub')}</p>
          </div>
          <ol className="sub-how">
            {TX.how.map((s, i) => <li key={i}><b className="step-no">{i + 1}</b><span>{s[tx.i]}</span></li>)}
          </ol>

          {user === null && (
            <section className="card pad">
              <h2 className="h3">{tx('sign_in_send')}</h2>
              <Link to={`/login?next=${encodeURIComponent('/subscribe')}`} className="btn btn-primary">{tx('sign_in')}</Link>
            </section>
          )}

          <section className="card pad">
            <h2 className="h3"><span className="num-badge">1</span> {tx('s_flowers')}</h2>
            <div className="pack-grid" role="radiogroup" aria-label={tx('s_flowers')}>
              {packs.map((p) => (
                <button key={p.id} type="button" role="radio" aria-checked={packId === p.id} className={`pack-card ${packId === p.id ? 'on' : ''}`} onClick={() => setPackId(p.id)}>
                  <span className="pack-top"><span className="pack-icon" aria-hidden="true">{p.icon}</span><strong>{nameOf(p)}</strong></span>
                  <span className="pack-desc">{p.description}</span>
                  <ul className="pack-items">{p.items.map((i) => <li key={i.product_id}>{nameOf(i)} <small>{qtyText(i.quantity, i)}</small></li>)}</ul>
                  <span className="pack-price"><b>{inr(p.month_price)}</b> / {tx.te ? 'నెల' : 'month'}<small>{tx('per_morning', inr(p.day_price))}</small></span>
                </button>
              ))}
              <button type="button" role="radio" aria-checked={packId === 'own'} className={`pack-card pack-own ${packId === 'own' ? 'on' : ''}`} onClick={() => setPackId('own')}>
                <span className="pack-top"><span className="pack-icon" aria-hidden="true">✍️</span><strong>{tx('own').replace('✍️ ', '')}</strong></span>
                <span className="pack-desc">{tx('own_sub')}</span>
              </button>
            </div>

            {packId === 'own' && (
              <div className="own-box">
                {own.length ? (
                  <ul className="pooja-list">
                    {own.map((l, i) => (
                      <li key={l.product.id} className={l.quantity > 0 ? '' : 'off'}>
                        <ProductImage src={l.product.image_url} alt="" className="pooja-thumb" />
                        <span className="pooja-name">{nameOf(l.product)}<small>{l.product.unit_grams ? `${l.product.unit_grams} g` : l.product.unit_label} · {inr(l.product.price)}</small></span>
                        <div className="qty qty-sm" role="group" aria-label={`Amount of ${l.product.name}`}>
                          <button type="button" onClick={() => setOwn((ls) => ls.map((x, k) => (k === i ? { ...x, quantity: Math.max(0, x.quantity - 1) } : x)))} disabled={l.quantity <= 0} aria-label="Less">−</button>
                          <span className="qty-value" aria-live="polite">{l.quantity > 0 ? qtyText(l.quantity, l.product).replace(/ · .*/, '') : '—'}</span>
                          <button type="button" onClick={() => setOwn((ls) => ls.map((x, k) => (k === i ? { ...x, quantity: Math.min(100, x.quantity + 1) } : x)))} aria-label="More">+</button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : <p className="muted small">{tx('own_empty')}</p>}
                <h3 className="h4">{tx('add_more')}</h3>
                <ul className="shelf-grid">
                  {products.map((p) => {
                    const added = inOwn.has(p.id);
                    return (
                      <li key={p.id}>
                        <button type="button" className={`shelf-tile ${added ? 'added' : ''}`} disabled={added} onClick={() => setOwn((ls) => [...ls, { product: p, quantity: 1 }])} aria-label={added ? `${nameOf(p)} is in your pack` : `Add ${nameOf(p)}`}>
                          <ProductImage src={p.image_url} alt="" className="shelf-img" />
                          <span className="shelf-name">{nameOf(p)}</span>
                          <span className={`shelf-add ${added ? 'on' : ''}`}>{added ? '✓' : `+ ${inr(p.price)}`}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>

          <fieldset className="checkout-steps" disabled={!user}>
            <section className="card pad">
              <h2 className="h3"><span className="num-badge">2</span> {tx('s_days')}</h2>
              <div className="date-chips">
                <button type="button" className={`chip chip-sm ${dows.length === 7 ? 'chip-on' : ''}`} onClick={() => setDows([1, 2, 3, 4, 5, 6, 7])}>{tx('every_day')}</button>
                <button type="button" className={`chip chip-sm ${dows.join() === '1,2,3,4,5,6' ? 'chip-on' : ''}`} onClick={() => setDows([1, 2, 3, 4, 5, 6])}>{tx('mon_sat')}</button>
                <button type="button" className={`chip chip-sm ${dows.join() === '5,7' ? 'chip-on' : ''}`} onClick={() => setDows([5, 7])}>{tx('fridays')}</button>
              </div>
              <div className="dow-row" role="group" aria-label={tx('s_days')}>
                {DOW.map(([d, en, te]) => (
                  <button key={d} type="button" aria-pressed={dows.includes(d)} className={`dow ${dows.includes(d) ? 'on' : ''}`} onClick={() => toggleDow(d)}>{tx.te ? te : en}</button>
                ))}
              </div>

              <h3 className="h4 sub-h">{tx('s_time')}</h3>
              <div className="slot-list" role="radiogroup" aria-label={tx('s_time')}>
                {slots.map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={slot === s} className={`slot ${slot === s ? 'on' : ''}`} onClick={() => setSlot(s)}><strong>{s}</strong></button>
                ))}
              </div>

              <h3 className="h4 sub-h">{tx('s_period')}</h3>
              <div className="period-row" role="radiogroup" aria-label={tx('s_period')}>
                <button type="button" role="radio" aria-checked={months === 1} className={`slot ${months === 1 ? 'on' : ''}`} onClick={() => setMonths(1)}><strong>{tx('m1')}</strong></button>
                <button type="button" role="radio" aria-checked={months === 3} className={`slot ${months === 3 ? 'on' : ''}`} onClick={() => setMonths(3)}><strong>{tx('m3')}</strong><small className="save-tag">{tx('save5')}</small></button>
              </div>

              <h3 className="h4 sub-h">{tx('s_start')}</h3>
              <div className="date-chips" role="radiogroup" aria-label={tx('s_start')}>
                {starts.map((d, i) => (
                  <button key={d} type="button" role="radio" aria-checked={start === d} className={`chip ${start === d ? 'chip-on' : ''}`} onClick={() => setStart(d)}>
                    {i === 0 ? tx('tomorrow') : dayText(d, tx.te)}
                  </button>
                ))}
              </div>
            </section>

            <section className="card pad">
              <h2 className="h3"><span className="num-badge">3</span> {tx('s_where')}</h2>
              <div className="addr-choices">
                {(addrs.data || []).map((a) => (
                  <label key={a.id} className={`addr-choice ${addressId === a.id ? 'on' : ''}`}>
                    <input type="radio" name="sub-addr" checked={addressId === a.id} onChange={() => setAddressId(a.id)} />
                    <span><strong>{a.label}</strong> · {a.contact_name}<br /><small className="muted">{a.line1}{a.landmark ? `, ${a.landmark}` : ''}, {a.city} {a.pincode}</small>
                      {!a.serviceable_city && <><br /><small className="error-text">{tx('no_service')}</small></>}</span>
                  </label>
                ))}
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setAdding(true)}>{tx('new_address')}</button>
              </div>
              <label className="check-line"><input type="checkbox" checked={callMe} onChange={(e) => setCallMe(e.target.checked)} /> <span>{tx('call_me')}</span></label>
              <label className="field note-field"><span>{tx('note')}</span>
                <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx('note_ph')} />
              </label>
            </section>
          </fieldset>

          <section className="card pad est-box" aria-live="polite">
            <span className="est-label">{tx('est_title')}</span>
            <strong className="est-amount">{items.length && n ? inr(est) : '—'}</strong>
            <span className="small muted">{tx('est_line', n, `${daysText(dows, tx)} · ${slot || ''}`)}{months === 3 ? ` · ${tx('save5')}` : ''}</span>
            <span className="small muted">{tx('est_note')}</span>
          </section>

          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <div className="send-bar">
            <button className="btn btn-primary btn-lg btn-block" disabled={busy || missing.length > 0} onClick={send}>{busy ? tx('sending') : tx('send')}</button>
            {missing.length > 0 && <p className="todo-note">{tx('still_needed')} <strong>{missing.join(', ')}</strong></p>}
          </div>
        </div>
      </div>
      <Modal open={adding} title="New address" onClose={() => setAdding(false)}>
        <AddressForm start={location} onCancel={() => setAdding(false)} onSaved={(a) => { setAdding(false); addrs.reload(); setAddressId(a.id); }} />
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------------------
// One subscription: price, payment, calendar
// ---------------------------------------------------------------------------
function upiLink({ upiId, name, amount, note }) {
  const p = new URLSearchParams({ pa: upiId, pn: name || 'LocalPhoolwala', am: Number(amount).toFixed(2), cu: 'INR', tn: note || '' });
  return `upi://pay?${p.toString().replace(/\+/g, '%20')}`;
}

function UpiBox({ s, busy, onPaid }) {
  const tx = useSubTx();
  const [src, setSrc] = useState(null);
  const [utr, setUtr] = useState('');
  const link = s.city_upi_id ? upiLink({ upiId: s.city_upi_id, name: s.city_upi_name, amount: s.price, note: s.sub_no }) : null;
  useEffect(() => {
    let live = true;
    if (link) QRCode.toDataURL(link, { width: 220, margin: 1, errorCorrectionLevel: 'M' }).then((d) => live && setSrc(d), () => live && setSrc(null));
    return () => { live = false; };
  }, [link]);
  if (!link) return <p className="notice-note">{tx('no_upi')}</p>;
  const ok = /^[A-Za-z0-9]{6,30}$/.test(utr.trim());
  return (
    <div className="upi-pay">
      <h3 className="h4">{tx('pay_upi')}</h3>
      <div className="upi-pay-row">
        {src ? <img src={src} width="180" height="180" alt={`UPI QR to pay ${inr(s.price)} to ${s.city_upi_name || s.city_upi_id}`} /> : <div className="upi-blank"><Spinner /></div>}
        <div>
          <p className="small muted">{tx('scan')}</p>
          <p className="upi-to"><strong>{s.city_upi_name || 'LocalPhoolwala'}</strong><br /><span className="mono small">{s.city_upi_id}</span></p>
          <a className="btn btn-outline btn-sm" href={link}>{tx('open_upi')}</a>
        </div>
      </div>
      <label className="field"><span>{tx('utr')}</span>
        <input inputMode="numeric" value={utr} maxLength={30} onChange={(e) => setUtr(e.target.value.replace(/[^A-Za-z0-9]/g, ''))} placeholder="e.g. 412345678901" />
      </label>
      <button className="btn btn-primary btn-block" disabled={busy || !ok} onClick={() => onPaid('upi', utr.trim())}>{tx('paid_btn')}</button>
    </div>
  );
}

export function SubscriptionPage() {
  const { id } = useParams();
  const { user } = useSession();
  const { nameOf } = useStore();
  const tx = useSubTx();
  const toast = useToast();
  const nav = useNavigate();
  const sub = useData(() => (user ? api.get(`/customer/subscriptions/${id}`) : Promise.resolve(null)), [id, user?.id], { pollMs: 15000 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (user === null) return <Navigate to={`/login?next=${encodeURIComponent(`/subscriptions/${id}`)}`} replace />;
  if (sub.error) return <div className="lp"><div className="container page"><div className="alert alert-error">{sub.error.message}</div><Link to="/orders" className="btn btn-primary">{tx('my_orders')}</Link></div></div>;
  if (!sub.data) return <div className="lp"><div className="container page"><Spinner /></div></div>;
  const s = sub.data;

  const act = async (path, body, okMsg) => {
    setError(null);
    setBusy(true);
    try {
      const r = await api.post(`/customer/subscriptions/${s.id}/${path}`, body || {});
      if (path === 'renew') { toast(okMsg, 'success'); nav(`/subscriptions/${r.id}`); return; }
      sub.setData(r);
      if (okMsg) toast(okMsg, 'success');
    } catch (e) {
      setError(e.message);
      sub.reload();
    } finally {
      setBusy(false);
    }
  };
  const step = { requested: 1, quoted: 2, payment_review: 3, active: 4, completed: 4, stopped: 4 }[s.status] || 0;
  const n = s.deliveries_planned;
  const shownDays = s.deliveries.filter((d) => d.status !== 'cancelled' || s.status === 'stopped');

  return (
    <div className="lp">
      <div className="container page talk-page sub-page">
        <nav className="crumbs" aria-label="Breadcrumb"><BackBtn to="/orders" /><Link to="/orders">{tx('my_orders')}</Link> › <span>{s.sub_no}</span></nav>
        <div className="talk-head card pad">
          <div>
            <h1 className="h2">{s.icon || '🌼'} {s.title}</h1>
            <p className="muted small">{s.sub_no} · {tx('months_n', s.months)} · {daysText(s.days_of_week, tx)} · {s.time_slot}<br />{s.address.line1}{s.address.landmark ? `, ${s.address.landmark}` : ''}, {s.address.city} {s.address.pincode}</p>
          </div>
          <span className={`talk-status ${SUB_STATUS[s.status]}`}>{tx(`st_${s.status}`)}</span>
        </div>

        {step > 0 && (
          <ol className="sub-steps" aria-label="Progress">
            {['step1', 'step2', 'step3', 'step4'].map((k, i) => (
              <li key={k} className={i + 1 < step || (i + 1 === step && step === 4) ? 'done' : i + 1 === step ? 'now' : ''}><span>{i + 1}</span>{tx(k)}</li>
            ))}
          </ol>
        )}

        <section className="card pad talk-actions">
          {s.status === 'requested' && (
            <>
              <p className="wait-note">{tx('wait_price')}</p>
              <div className="price-now"><span>{tx('est_title')}</span><strong>{inr(s.estimate)}</strong><small className="muted">{tx('est_line', n, daysText(s.days_of_week, tx))}</small></div>
            </>
          )}
          {s.status === 'quoted' && (
            <>
              <div className="price-now">
                <span>{tx('price_for', tx('months_n', s.months), n)}</span>
                <strong>{inr(s.price)}</strong>
                <small className="muted">{tx('each_morning', inr(Math.round(Number(s.price) / n)))}</small>
              </div>
              {s.team_message && <div className="bubble shop"><span>{tx('team_says')}</span>{s.team_message}</div>}
              <UpiBox s={s} busy={busy} onPaid={(method, reference) => act('pay', { method, reference }, tx('t_paid'))} />
              <p className="or-line"><span>{tx('or')}</span></p>
              <button className="btn btn-outline btn-block" disabled={busy} onClick={() => act('pay', { method: 'cash' }, tx('t_paid'))}>{tx('pay_cash')}</button>
              <p className="muted small center">{tx('cash_note')}</p>
            </>
          )}
          {s.status === 'payment_review' && (
            <>
              <div className="price-now"><span>{tx('price_for', tx('months_n', s.months), n)}</span><strong>{inr(s.price)}</strong></div>
              <p className="wait-note">{tx('checking', s.pay_method, s.pay_ref)}</p>
            </>
          )}
          {['active', 'completed', 'stopped'].includes(s.status) && (
            <>
              <div className="sub-stats">
                <div><span>{tx('next')}</span><strong>{s.next_day ? dayText(s.next_day, tx.te) : '—'}</strong></div>
                <div><span>{tx('left')}</span><strong>{s.counts.left}</strong></div>
                <div><span>{tx('delivered')}</span><strong>{s.counts.delivered}</strong></div>
                <div><span>{tx('ends')}</span><strong>{s.end_date ? dayText(s.end_date, tx.te) : '—'}</strong></div>
              </div>
              {s.shop_name && <p className="small muted center">{tx('by', s.shop_name, s.agent_name)}</p>}
              {s.status === 'stopped' && <p className="notice-note"><strong>{tx('st_stopped')}</strong>{s.close_reason ? ` — ${s.close_reason}` : ''}{Number(s.refund_amount) > 0 ? ` · ${tx('refund', inr(s.refund_amount))}` : ''}</p>}
              {s.renewed_to ? <Link to={`/subscriptions/${s.renewed_to}`} className="btn btn-outline btn-block">{tx('see_renewal')}</Link> : s.can_renew && (
                <div className="row-gap renew-row">
                  <button className="btn btn-primary" disabled={busy} onClick={() => act('renew', { months: 1 }, tx('renewed'))}>{tx('renew')}</button>
                  <button className="btn btn-outline" disabled={busy} onClick={() => act('renew', { months: 3 }, tx('renewed'))}>{tx('renew3')}</button>
                </div>
              )}
            </>
          )}
          {['cancelled', 'declined'].includes(s.status) && (
            <div className="done-box">
              <p><strong>{tx(`st_${s.status}`)}</strong>{s.close_reason ? ` — ${s.close_reason}` : ''}</p>
              <Link to="/subscribe" className="btn btn-primary">{tx('new_req')}</Link>
            </div>
          )}

          {['requested', 'quoted', 'payment_review', 'active'].includes(s.status) && (
            s.call_me && !s.called_at ? <p className="small muted center">{tx('will_call')}</p>
              : <>
                {s.called_at && s.call_me && <p className="small muted center">{tx('called', fmtDateTime(s.called_at))}</p>}
                <button className="btn btn-ghost btn-sm btn-block" disabled={busy} onClick={() => act('call', {}, tx('t_call'))}>{tx('ask_call')}</button>
              </>
          )}
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {s.can_cancel && (
            <button className="btn btn-danger-ghost btn-sm cancel-link" disabled={busy} onClick={() => window.confirm(tx('cancel_q')) && act('cancel', { reason: 'Cancelled by the customer' }, tx('t_cancelled'))}>{tx('cancel')}</button>
          )}
        </section>

        {shownDays.length > 0 && (
          <section className="card pad">
            <h2 className="h3">{tx('cal')}</h2>
            {s.status === 'active' && <p className="small muted">{tx('cal_hint')}</p>}
            <ul className="sub-cal">
              {shownDays.map((d) => {
                const canSkip = s.status === 'active' && d.can_change && d.status === 'planned';
                const canUndo = s.status === 'active' && d.can_change && d.status === 'skipped';
                const label = dayText(d.day, tx.te);
                const body = <><span className="sub-cal-day">{label}</span><span className="sub-cal-st">{tx(`d_${d.status}`)}</span></>;
                return (
                  <li key={d.id}>
                    {canSkip || canUndo ? (
                      <button type="button" className={`sub-cal-cell st-${d.status} can`} disabled={busy}
                        aria-label={`${label}: ${tx(`d_${d.status}`)}. ${canSkip ? 'Skip' : 'Get flowers again'}`}
                        onClick={() => window.confirm(tx(canSkip ? 'skip_q' : 'unskip_q', label)) && act(canSkip ? 'skip' : 'unskip', { day: ymd(d.day) }, tx(canSkip ? 't_skipped' : 't_unskipped'))}>
                        {body}
                      </button>
                    ) : <div className={`sub-cal-cell st-${d.status}`}>{body}</div>}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <details className="card pad talk-list" open={s.status === 'requested'}>
          <summary><strong>{tx('plan')}</strong> · {tx('n_flowers', s.items.length)} · {tx('months_n', s.months)}</summary>
          <ul>{s.items.map((i) => <li key={i.product_id}>{nameOf(i)} {qtyText(i.quantity, i)}</li>)}</ul>
          <p className="small muted">{daysText(s.days_of_week, tx)} · {s.time_slot} · {tx('s_start')} {dayText(s.start_date, tx.te)}</p>
          {s.customer_note && <p className="small muted">📝 {s.customer_note}</p>}
        </details>
      </div>
    </div>
  );
}

/** "Daily flower plans" on My orders */
export function SubscriptionList() {
  const { user } = useSession();
  const tx = useSubTx();
  const list = useData(() => (user ? api.get('/customer/subscriptions') : Promise.resolve([])), [user?.id], { pollMs: 30000 });
  const items = list.data || [];
  if (!items.length) return null;
  return (
    <div className="lp lp-inline">
      <section className="price-req-list">
        <h2 className="h3">{tx('list_title')}</h2>
        <div className="stack">
          {items.map((s) => (
            <Link key={s.id} to={`/subscriptions/${s.id}`} className="card order-row-main pr-row">
              <div className="order-row-top"><strong>{s.icon || '🌼'} {s.title}</strong><span className={`talk-status ${SUB_STATUS[s.status]}`}>{tx(`st_${s.status}`)}</span></div>
              <p className="muted small">{s.sub_no} · {tx('months_n', s.months)} · {daysText(s.days_of_week, tx)} · {s.time_slot}
                {s.price ? <> · <strong>{inr(s.price)}</strong></> : <> · ~{inr(s.estimate)}</>}
                {s.status === 'active' && s.next_day ? <> · {tx('next')}: {dayText(s.next_day, tx.te)}</> : null}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
