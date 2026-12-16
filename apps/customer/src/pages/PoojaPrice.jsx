import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useData } from '@phoolwala/shared/hooks.js';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { Modal, useToast } from '@phoolwala/shared/ui.jsx';
import { fmtDateTime, todayIST } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { useStore, locQuery } from '../store.jsx';
import { AddressForm } from '../components/AddressForm.jsx';
import { inr, ProductImage, Spinner, BackBtn } from '../site/components.jsx';

/*
 * "Big pooja? Get your price" — same flow and look as the original LocalPhoolwala site, but the list goes to the
 * LocalPhoolwala city team (not to one shop). The team calls local shops, agrees a price with one of them and sends
 * the customer a price. The customer can bargain 2 times; a 🔒 final price can only be accepted or cancelled.
 */

const TX = {
  st_new: ['Waiting for our price', 'మా ధర కోసం వేచి ఉంది'],
  st_quoted: ['We sent a price', 'మేము ధర పంపాం'],
  st_countered: ['Waiting for our answer', 'మా జవాబు కోసం వేచి ఉంది'],
  st_accepted: ['Order placed', 'ఆర్డర్ అయింది'],
  st_cancelled: ['Cancelled', 'క్యాన్సిల్ అయింది'],
  st_declined: ['We could not take it', 'మేము తీసుకోలేకపోయాం'],
  st_expired: ['Expired', 'గడువు ముగిసింది'],
  my_orders: ['My orders', 'నా ఆర్డర్లు'],
  your_list: ['Your list', 'మీ లిస్ట్'],
  n_items: [(k) => `${k} items`, (k) => `${k} వస్తువులు`],
  team: ['🌼 LocalPhoolwala team', '🌼 LocalPhoolwala టీమ్'],
  you: ['🙂 You', '🙂 మీరు'],
  got_list: ['We have your list. We are calling local shops for the best price.', 'మీ లిస్ట్ అందింది. మంచి ధర కోసం లోకల్ షాపులకు కాల్ చేస్తున్నాం.'],
  final_price: ['🔒 Final price', '🔒 ఫైనల్ ధర'],
  see_item_prices: ['See the price of every item', 'ఒక్కో వస్తువు ధర చూడండి'],
  delivery: ['Delivery', 'డెలివరీ'],
  discount: ['Discount', 'తగ్గింపు'],
  price: ['Price', 'ధర'],
  wait_new: ['⏳ Our team is checking your list with local shops. You will see the price here — this page updates by itself.', '⏳ మా టీమ్ మీ లిస్ట్‌ను లోకల్ షాపులతో చూస్తోంది. ధర ఇక్కడే కనిపిస్తుంది — ఈ పేజీ దానంతట అదే అప్‌డేట్ అవుతుంది.'],
  wait_counter: [(a) => <>⏳ You offered <strong>{a}</strong>. Waiting for our answer…</>, (a) => <>⏳ మీరు <strong>{a}</strong> చెప్పారు. మా జవాబు కోసం వేచి ఉంది…</>],
  our_price: ['Our price', 'మా ధర'],
  valid_until: [(d) => `Valid until ${d}`, (d) => `${d} వరకు ఉంటుంది`],
  accept_btn: [(a) => `✅ Accept ${a} & place order`, (a) => `✅ ${a}కి ఒప్పుకుని ఆర్డర్ చేయండి`],
  cod_on: [(d, sl) => `Cash on delivery · ${d}, ${sl}`, (d, sl) => `డెలివరీ సమయంలో క్యాష్ · ${d}, ${sl}`],
  offer_btn: [(k) => `💬 Offer my price (${k} ${k === 1 ? 'chance' : 'chances'} left)`, (k) => `💬 నా ధర చెప్పండి (ఇంకా ${k} ${k === 1 ? 'అవకాశం' : 'అవకాశాలు'})`],
  your_price: ['Your price (₹)', 'మీ ధర (₹)'],
  lowest: [
    (a, last) => <>Lowest you can offer: <strong>{a}</strong> (70 % of our price). {last ? 'This is your last offer — after it we send a final price.' : ''}</>,
    (a, last) => <>మీరు చెప్పగల తక్కువ ధర: <strong>{a}</strong> (మా ధరలో 70 %). {last ? 'ఇది మీ చివరి అవకాశం — తర్వాత మేము ఫైనల్ ధర పంపుతాం.' : ''}</>,
  ],
  message_opt: ['Message (optional)', 'మెసేజ్ (కావాలంటే)'],
  message_ph: ['e.g. Regular customer, please reduce', 'ఉదా: రెగ్యులర్ కస్టమర్, కొంచెం తగ్గించండి'],
  send_amt: [(a) => (a ? `Send ${a}` : 'Send my price'), (a) => (a ? `${a} పంపండి` : 'నా ధర పంపండి')],
  back: ['Back', 'వెనక్కి'],
  enter_between: [(a, b) => `Enter between ${a} and ${b}`, (a, b) => `${a} నుండి ${b} మధ్య టైప్ చేయండి`],
  no_more: ['This is the final price — no more bargaining.', 'ఇది ఫైనల్ ధర — ఇక బేరం లేదు.'],
  agreed: [(a) => `✅ Price agreed: ${a}`, (a) => `✅ ధర ఖరారైంది: ${a}`],
  placed_for: [
    (no, d, sl, shop) => <>Your order <strong>{no}</strong> is placed for {d}, {sl}{shop ? <> · prepared by <strong>{shop}</strong></> : null}. Pay cash on delivery.</>,
    (no, d, sl, shop) => <>మీ ఆర్డర్ <strong>{no}</strong> {d}, {sl}కి బుక్ అయింది{shop ? <> · <strong>{shop}</strong> సిద్ధం చేస్తుంది</> : null}. డెలివరీ సమయంలో క్యాష్ కట్టండి.</>,
  ],
  track: ['Track my order →', 'నా ఆర్డర్ చూడండి →'],
  send_new: ['Send a new list', 'కొత్త లిస్ట్ పంపండి'],
  cancel_confirm: ['Cancel this price request? No order will be placed.', 'ఈ ధర రిక్వెస్ట్ క్యాన్సిల్ చేయాలా? ఏ ఆర్డర్ బుక్ అవ్వదు.'],
  cancel_req: ['Cancel request', 'రిక్వెస్ట్ క్యాన్సిల్ చేయండి'],
  t_order: ['Order placed! 🌼', 'ఆర్డర్ అయింది! 🌼'],
  t_price_sent: ['Your price was sent', 'మీ ధర పంపాం'],
  t_cancelled: ['Request cancelled', 'రిక్వెస్ట్ క్యాన్సిల్ అయింది'],
  t_list_sent: ['Sent! Our team will send you a price.', 'పంపాం! మా టీమ్ మీకు ధర పంపుతుంది.'],
  price_requests: ['🪔 Price requests', '🪔 ధర రిక్వెస్ట్‌లు'],
  order_no: [(o) => `order ${o}`, (o) => `ఆర్డర్ ${o}`],
  items_ready: [(k) => `${k} items ready · change anything`, (k) => `${k} వస్తువులు రెడీ · ఏదైనా మార్చవచ్చు`],
  get_price: ['Get your price →', 'మీ ధర తెలుసుకోండి →'],
  custom_title: ['Wedding, function or other pooja', 'పెళ్లి, శుభకార్యం లేదా ఇతర పూజ'],
  custom_sub: ['Make your own list — flowers, garlands, decoration', 'మీ సొంత లిస్ట్ — పూలు, దండలు, డెకరేషన్'],
  make_list: ['Make a list →', 'లిస్ట్ చేయండి →'],
  sign_in_send: ['Sign in to send your list', 'లిస్ట్ పంపడానికి సైన్ ఇన్ చేయండి'],
  sign_in: ['Sign in', 'సైన్ ఇన్'],
  event_name: ['Name of the pooja / event *', 'పూజ / వేడుక పేరు *'],
  change_amounts: ['Change the amounts with − / +. Set an item to 0 to leave it out.', '− / + తో మోతాదు మార్చండి. వద్దనుకుంటే 0 చేయండి.'],
  write_own: ['✍️ Or write your own list', '✍️ లేదా మీ లిస్ట్ మీరే రాయండి'],
  write_hint: ['(one item per line — our team reads it and adds the price)', '(ఒక్కో లైన్‌లో ఒక్కో వస్తువు — మా టీమ్ చదివి ధర చెబుతుంది)'],
  n_written: [(k) => `${k} item${k > 1 ? 's' : ''} written`, (k) => `${k} వస్తువులు రాశారు`],
  anything_else: ['Anything else?', 'ఇంకా ఏమైనా?'],
  anything_hint: ['(coconuts, camphor, decoration …)', '(కొబ్బరికాయలు, కర్పూరం, డెకరేషన్ …)'],
  item_ph: ['Item, e.g. Coconut', 'వస్తువు, ఉదా: కొబ్బరికాయ'],
  how_many: ['How many', 'ఎన్ని'],
  add_another: ['+ Add another item', '+ ఇంకో వస్తువు'],
  note_team: ['Note for our team', 'మా టీమ్‌కి నోట్'],
  note_ph_custom: ['Number of guests, colours, decoration ideas…', 'అతిథుల సంఖ్య, రంగులు, డెకరేషన్ ఆలోచనలు…'],
  note_ph_pooja: ['e.g. 18 steps, 6 swamis, padi decoration at 6 PM', 'ఉదా: 18 మెట్లు, 6 స్వాములు, సాయంత్రం 6కి పడి డెకరేషన్'],
  where: ['Where', 'ఎక్కడ'],
  date_time: ['Pooja date & time', 'పూజ తేదీ & సమయం'],
  from_tomorrow: [<>⏰ Pooja orders are delivered <strong>from tomorrow onwards</strong>, so our team has time to arrange fresh flowers.</>,
    <>⏰ పూజ ఆర్డర్లు <strong>రేపటి నుండి</strong> డెలివరీ అవుతాయి — తాజా పూలు సిద్ధం చేయడానికి మా టీమ్‌కి సమయం కావాలి.</>],
  sending: ['Sending…', 'పంపుతున్నాం…'],
  send_list: ['📨 Send my list — get the price', '📨 నా లిస్ట్ పంపండి — ధర తెలుసుకోండి'],
  still_needed: ['⚠ Still needed:', '⚠ ఇంకా కావాలి:'],
  m_sign_in: ['sign in', 'సైన్ ఇన్'],
  m_one_item: ['at least one item', 'కనీసం ఒక వస్తువు'],
  m_shorter: ['a shorter written list (40 lines at most)', 'చిన్న లిస్ట్ (40 లైన్ల లోపు)'],
  m_event_name: ['name of the pooja / event', 'పూజ / వేడుక పేరు'],
  m_address: ['the address', 'అడ్రస్'],
  m_slot: ['date and time', 'తేదీ, సమయం'],
  no_payment: ['No payment now. You only order if you accept the price.', 'ఇప్పుడు డబ్బు కట్టనవసరం లేదు. ధర ఒప్పుకుంటేనే ఆర్డర్ అవుతుంది.'],
  add_pooja: ['➕ Add pooja flowers & leaves', '➕ పూజ పూలు & ఆకులు జోడించండి'],
  hide: ['Hide ▲', 'దాచండి ▲'],
  show: ['Show ▼', 'చూపించండి ▼'],
  added: ['✓ Added', '✓ జోడించారు'],
  add: ['+ Add', '+ జోడించు'],
  search_ph: ['🔍 Add more flowers — type a name', '🔍 ఇంకా పూలు — పేరు టైప్ చేయండి'],
  nothing_found: ['Nothing found — add it under “Anything else?”', 'దొరకలేదు — “ఇంకా ఏమైనా?”లో రాయండి'],
  new_address: ['+ New address', '+ కొత్త అడ్రస్'],
  no_service: ['We do not deliver here yet', 'ఇక్కడ ఇంకా డెలివరీ లేదు'],
  not_found: ['This pooja list is not available', 'ఈ పూజ లిస్ట్ అందుబాటులో లేదు'],
  see_all: ['See all', 'అన్నీ చూడండి'],
};

const STATUS = {
  new: ['wait', 'st_new'], quoted: ['you', 'st_quoted'], countered: ['wait', 'st_countered'], accepted: ['done', 'st_accepted'],
  cancelled: ['off', 'st_cancelled'], declined: ['off', 'st_declined'], expired: ['off', 'st_expired'],
};

function useTx() {
  const { lang } = useStore();
  const i = lang === 'te' ? 1 : 0;
  const tx = (key, ...args) => { const v = TX[key][i]; return typeof v === 'function' ? v(...args) : v; };
  tx.te = i === 1;
  return tx;
}

const dayText = (d) => new Date(`${String(d).slice(0, 10)}T00:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
/** "3 kg" / "500 g" for loose flowers (packs of 50 g), "× 4 · approx. 3 ft" for the rest */
export function qtyText(q, p) {
  if (p.unit_grams) {
    const g = q * p.unit_grams;
    return g >= 1000 ? `${Math.round(g / 100) / 10} kg` : `${g} g`;
  }
  return `× ${q}${p.unit_label ? ` · ${p.unit_label}` : ''}`;
}

// ---------------------------------------------------------------------------
// Bargaining explained in BOTH languages (the chosen language first)
// ---------------------------------------------------------------------------
export const BARGAIN_TEXT = {
  flow: {
    en: <>Make your list → our team calls local shops and sends you a price → <strong>you can bargain</strong> → accept and your order is placed. Cash on delivery.</>,
    te: <>లిస్ట్ చేయండి → మా టీమ్ లోకల్ షాపులకు కాల్ చేసి ధర పంపుతుంది → <strong>మీరు బేరం చేయవచ్చు</strong> → ఒప్పుకుంటే ఆర్డర్ అవుతుంది. డెలివరీ సమయంలో క్యాష్.</>,
  },
  more: { en: 'How does bargaining work? See full details', te: 'బేరం ఎలా చేయాలి? పూర్తి వివరాలు చూడండి' },
  steps: [
    { en: ['Send your list', 'Flowers, garlands, leaves and anything else — with the date and place. No payment now.'],
      te: ['మీ లిస్ట్ పంపండి', 'పూలు, దండలు, ఆకులు, ఇంకా ఏమైనా — తేదీ, ప్రదేశంతో. ఇప్పుడు డబ్బు కట్టనవసరం లేదు.'] },
    { en: ['We send a price', 'Our team calls local shops for the best fresh flowers and sends you one price — usually within a few hours. You see the price of every item. The price is open for 48 hours.'],
      te: ['మేము ధర పంపుతాం', 'మా టీమ్ లోకల్ షాపులకు కాల్ చేసి మంచి తాజా పూలకు ధర పంపుతుంది — సాధారణంగా కొన్ని గంటల్లో. ప్రతి వస్తువు ధర కనిపిస్తుంది. ఆ ధర 48 గంటలు ఉంటుంది.'] },
    { en: ['Bargain if you like — 2 times', 'Tap “Offer my price” and type your price. Lowest you can offer is 70 % of our price — e.g. our price ₹10,000 → you can offer ₹7,000 or more.'],
      te: ['కావాలంటే బేరం చేయండి — 2 సార్లు', '“నా ధర చెప్పండి” నొక్కి మీ ధర టైప్ చేయండి. మా ధరలో 70 % కంటే తక్కువ చెప్పలేరు — ఉదా: మా ధర ₹10,000 అయితే ₹7,000 లేదా ఎక్కువ చెప్పవచ్చు.'] },
    { en: ['We answer', 'We agree to your price or send a new one. 🔒 “Final price” means no more bargaining — only accept or cancel.'],
      te: ['మేము జవాబు ఇస్తాం', 'మీ ధరకు ఒప్పుకుంటాం, లేదా కొత్త ధర పంపుతాం. 🔒 “ఫైనల్ ధర” అంటే ఇక బేరం ఉండదు — ఒప్పుకోవచ్చు లేదా క్యాన్సిల్ చేయవచ్చు.'] },
    { en: ['Accept → your order is placed', 'Tap “Accept” and the order is booked at that price. Pay cash on delivery. Don’t like the price? Cancel — nothing is booked, nothing to pay.'],
      te: ['ఒప్పుకోండి → ఆర్డర్ అవుతుంది', '“ఒప్పుకుని ఆర్డర్ చేయండి” నొక్కితే ఆ ధరకు ఆర్డర్ బుక్ అవుతుంది. డెలివరీ సమయంలో క్యాష్ కట్టండి. ధర నచ్చలేదా? క్యాన్సిల్ చేయండి — ఏమీ బుక్ అవ్వదు, ఏమీ కట్టనవసరం లేదు.'] },
  ],
};

/** A text in the chosen language, with the other language underneath (smaller) */
export function Bi({ text, as: Tag = 'span', className = '' }) {
  const { lang } = useStore();
  const [first, second] = lang === 'te' ? ['te', 'en'] : ['en', 'te'];
  return (
    <Tag className={`bi ${className}`}>
      <span lang={first}>{text[first]}</span>
      <span className="bi-2" lang={second}>{text[second]}</span>
    </Tag>
  );
}

export function BargainGuide({ open = false }) {
  const { lang } = useStore();
  const [first, second] = lang === 'te' ? ['te', 'en'] : ['en', 'te'];
  return (
    <div className="bargain-guide">
      <Bi text={BARGAIN_TEXT.flow} as="p" className="pooja-cards-sub" />
      <details className="bargain-more" open={open}>
        <summary><Bi text={BARGAIN_TEXT.more} /></summary>
        <ol>
          {BARGAIN_TEXT.steps.map((s, i) => (
            <li key={i}>
              <b className="step-no">{i + 1}</b>
              <div>
                <strong lang={first}>{s[first][0]}</strong> <span lang={first}>— {s[first][1]}</span>
                <p className="bi-2" lang={second}><strong>{s[second][0]}</strong> — {s[second][1]}</p>
              </div>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cards: on the God's Seasonal Flowers page (pooja lists) and the functions / weddings pages (own list)
// ---------------------------------------------------------------------------
export function PoojaCards({ categorySlug, withCustom = false, heading }) {
  const { nameOf, lang } = useStore();
  const tx = useTx();
  const lists = useData(() => api.get(`/public/pooja-lists${categorySlug ? `?category=${encodeURIComponent(categorySlug)}` : ''}`), [categorySlug]);
  const shown = lists.data?.lists || [];
  if (!shown.length && !withCustom) return null;
  return (
    <div className="lp lp-inline">
      <section className="pooja-cards" aria-label="Get a price">
        {heading && <h2 className="section-title"><Bi text={heading} /></h2>}
        <BargainGuide />
        <div className="pooja-grid">
          {shown.map((l) => (
            <Link key={l.id} to={`/pooja/${l.slug}`} className="pooja-card">
              <span className="pooja-icon" aria-hidden="true">{l.icon}</span>
              <span className="pooja-text">
                <strong>{nameOf(l)}</strong>
                {lang !== 'te' && l.name_te && <span className="pooja-te" lang="te">{l.name_te}</span>}
                <small>{tx('items_ready', l.items.length)}</small>
              </span>
              <span className="pooja-go">{tx('get_price')}</span>
            </Link>
          ))}
          {withCustom && (
            <Link to="/pooja/custom" className="pooja-card pooja-card-custom">
              <span className="pooja-icon" aria-hidden="true">📝</span>
              <span className="pooja-text"><strong>{tx('custom_title')}</strong><small>{tx('custom_sub')}</small></span>
              <span className="pooja-go">{tx('make_list')}</span>
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// "Pooja samagri for this pooja": the matching ready kit from pooja stores (or the everyday essentials
// when there is no kit). It is a normal cart order at the store's price — the flowers come with the list.
// ---------------------------------------------------------------------------
const KIT_FOR = {
  'satyanarayana-vratham': 'pooja-satyanarayana-vratham-kit',
  gruhapravesam: 'pooja-gruhapravesam-kit',
  custom: 'pooja-wedding-pooja-kit',
};
const ESSENTIALS = ['pooja-camphor', 'pooja-agarbatti', 'pooja-pure-ghee', 'pooja-kumkum'];

function SamagriBox({ listSlug, catalog }) {
  const { nameOf, lang } = useStore();
  const te = lang === 'te';
  const prods = catalog?.products || [];
  const sold = (p) => p && Number(p.shop_count) > 0;
  const kit = prods.find((p) => p.slug === KIT_FOR[listSlug]);
  const items = sold(kit) ? [] : ESSENTIALS.map((s) => prods.find((p) => p.slug === s)).filter(sold);
  if (!sold(kit) && !items.length) return null;
  const stores = (n) => (te ? `${n} షాపుల్లో` : `${n} store${Number(n) === 1 ? '' : 's'}`);
  const inside = (kit?.description || '').replace(/^Includes:\s*/i, '');
  return (
    <section className="samagri-box" aria-label="Pooja samagri for this pooja">
      <div className="samagri-head">
        <span className="samagri-ico" aria-hidden="true">🛕</span>
        <div>
          <h2 className="h3"><Bi text={kit && sold(kit)
            ? { en: 'Pooja samagri for this pooja', te: 'ఈ పూజకు పూజ సామాగ్రి' }
            : { en: 'Pooja samagri you may need', te: 'మీకు కావలసిన పూజ సామాగ్రి' }} /></h2>
          <p className="samagri-note"><Bi text={{
            en: 'A separate order from a pooja store, at the store\'s price. Add it to your cart — your flowers come with the list above.',
            te: 'ఇది పూజ షాప్ నుండి వేరే ఆర్డర్, షాప్ ధరకే. కార్ట్‌లో వేయండి — మీ పూలు పై లిస్ట్‌తో వస్తాయి.',
          }} /></p>
        </div>
      </div>
      {sold(kit) ? (
        <Link to={`/product/${kit.id}`} className="samagri-kit">
          <ProductImage src={kit.image_url} alt="" className="samagri-kit-img" />
          <span className="samagri-kit-text">
            <strong>{nameOf(kit)}</strong>
            {inside && <small className="samagri-inside">{te ? 'లోపల: ' : 'Inside: '}{inside}</small>}
            <span className="samagri-price">{te ? '' : 'from '}<b>{inr(kit.min_price ?? kit.suggested_price)}</b>{te ? ' నుండి' : ''} · {stores(kit.shop_count)}</span>
          </span>
          <span className="samagri-go">{te ? 'షాపులు పోల్చి కొనండి' : 'Compare stores & add'} →</span>
        </Link>
      ) : (
        <div className="samagri-items">
          {items.map((p) => (
            <Link key={p.id} to={`/product/${p.id}`} className="samagri-item">
              <ProductImage src={p.image_url} alt="" className="samagri-item-img" />
              <strong>{nameOf(p)}</strong>
              <small>{te ? '' : 'from '}<b>{inr(p.min_price ?? p.suggested_price)}</b>{te ? ' నుండి' : ''}</small>
              <span className="samagri-item-go">{te ? 'పోల్చండి' : 'Compare'}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Make the list and send it
// ---------------------------------------------------------------------------
const SHELVES = [
  ['loose-flowers', '🌸 Loose flowers', '🌸 విడి పూలు'],
  ['garlands', '🌼 Garlands', '🌼 దండలు'],
  ['temple-offerings', '🛕 Temple flowers', '🛕 గుడి పూలు'],
  ['pooja-leaves', '🌿 Leaves', '🌿 ఆకులు'],
  ['decorations', '🏮 Decoration', '🏮 డెకరేషన్'],
];
const toLine = (p) => ({ product_id: p.product_id ?? p.id, name: p.name, name_te: p.name_te, unit_label: p.unit_label, unit_grams: p.unit_grams, image_url: p.image_url });
/** one press of + : 250 g of loose flowers, or one piece */
const stepOf = (p) => (p.unit_grams ? Math.max(1, Math.round(250 / p.unit_grams)) : 1);

export function PoojaRequestPage() {
  const { slug } = useParams();
  const custom = slug === 'custom';
  const { user } = useSession();
  const { nameOf, location } = useStore();
  const tx = useTx();
  const toast = useToast();
  const nav = useNavigate();
  const lists = useData(() => api.get('/public/pooja-lists'), []);
  const catalog = useData(() => api.get(`/public/catalog?${locQuery(location)}`), [location?.lat, location?.lng]);
  const addrs = useData(() => (user ? api.get('/customer/addresses') : Promise.resolve([])), [user?.id]);
  const tpl = custom ? null : lists.data?.lists.find((l) => l.slug === slug);

  const [lines, setLines] = useState(null);
  const [extras, setExtras] = useState([]);
  const [written, setWritten] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(todayIST(1));
  const [slot, setSlot] = useState(null);
  const [addressId, setAddressId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (lines || (!custom && !tpl)) return;
    setLines(custom ? [] : tpl.items.map((p) => ({ product: toLine(p), quantity: Number(p.quantity) })));
  }, [tpl, custom, lines]);
  useEffect(() => {
    const list = addrs.data || [];
    if (!addressId && list.length) setAddressId((list.find((a) => a.serviceable_city) || list[0]).id);
  }, [addrs.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!custom && lists.data && !tpl) {
    return <div className="lp"><div className="container page"><h1>{tx('not_found')}</h1><Link to="/category/god-seasonal-flowers" className="btn btn-primary">{tx('see_all')}</Link></div></div>;
  }
  if (!lines || !lists.data) return <div className="lp"><div className="container page"><Spinner /></div></div>;

  const chosen = lines.filter((l) => l.quantity > 0);
  const writtenItems = written.split('\n').map((s) => s.trim().replace(/^(\d{1,2}[.)]\s*|[-•*]\s*)/, '').trim()).filter((s) => s.length >= 2)
    .map((s) => ({ name: s.slice(0, 80), quantity: '' }));
  const allExtras = [...extras.filter((x) => x.name.trim().length >= 2).map((x) => ({ name: x.name.trim(), quantity: x.quantity.trim() })), ...writtenItems];
  const inList = new Set(lines.map((l) => l.product.product_id));
  const addLine = (p) => setLines((ls) => (ls.some((x) => x.product.product_id === (p.product_id ?? p.id)) ? ls : [...ls, { product: toLine(p), quantity: stepOf(p) }]));
  const addr = (addrs.data || []).find((a) => a.id === addressId);
  const days = Array.from({ length: 21 }, (_, i) => todayIST(i + 1));
  const missing = [];
  if (!user) missing.push(tx('m_sign_in'));   // (also while the sign-in is loading: the send button waits)
  if (!chosen.length && !allExtras.length) missing.push(tx('m_one_item'));
  if (allExtras.length > 40) missing.push(tx('m_shorter'));
  if (custom && title.trim().length < 3) missing.push(tx('m_event_name'));
  if (user && (!addr || !addr.serviceable_city)) missing.push(tx('m_address'));
  if (!slot) missing.push(tx('m_slot'));

  const send = async () => {
    setError(null);
    setBusy(true);
    try {
      const r = await api.post('/customer/price-requests', {
        template_id: tpl?.id || null,
        title: custom ? title.trim() : tpl.name,
        pooja_date: date, time_slot: slot, address_id: addressId,
        items: chosen.map((l) => ({ product_id: l.product.product_id, quantity: l.quantity })),
        extras: allExtras,
        note: note.trim() || null,
      });
      toast(tx('t_list_sent'), 'success');
      nav(`/price-requests/${r.id}`, { replace: true });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="lp">
        <div className="container page pooja-page">
          <nav className="crumbs" aria-label="Breadcrumb">
            <BackBtn to={custom ? '/category/functions' : '/category/god-seasonal-flowers'} />
            {custom ? <Link to="/category/functions">Functions &amp; Ceremonies</Link> : <Link to="/category/god-seasonal-flowers">God&apos;s Seasonal Flowers</Link>} › <span>{custom ? tx('your_list') : nameOf(tpl)}</span>
          </nav>
          <div className="page-head">
            <h1>{custom ? <Bi text={{ en: '📝 Your pooja / event list', te: '📝 మీ పూజ / వేడుక లిస్ట్' }} /> : `${tpl.icon} ${nameOf(tpl)}`}</h1>
            {custom
              ? <Bi as="p" className="muted" text={{ en: 'Add flowers, garlands and decoration. Our team sends a price — you can bargain before you order.', te: 'పూలు, దండలు, డెకరేషన్ జోడించండి. మా టీమ్ ధర పంపుతుంది — ఆర్డర్ చేసే ముందు మీరు బేరం చేయవచ్చు.' }} />
              : <p className="muted">{tpl.description}</p>}
          </div>
          <BargainGuide />

          {user === null && (
            <section className="card pad">
              <h2 className="h3">{tx('sign_in_send')}</h2>
              <Link to={`/login?next=${encodeURIComponent(`/pooja/${slug}`)}`} className="btn btn-primary">{tx('sign_in')}</Link>
            </section>
          )}

          <section className="card pad">
            <h2 className="h3"><span className="num-badge">1</span> {tx('your_list')}</h2>
            {custom && (
              <label className="field"><span>{tx('event_name')}</span>
                <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Bhavani deeksha pooja, Wedding mandap" />
              </label>
            )}
            {lines.length > 0 && <p className="muted small">{tx('change_amounts')}</p>}
            <ul className="pooja-list">
              {lines.map((l, i) => (
                <li key={l.product.product_id} className={l.quantity > 0 ? '' : 'off'}>
                  <ProductImage src={l.product.image_url} alt="" className="pooja-thumb" />
                  <span className="pooja-name">{nameOf(l.product)}<small>{l.product.unit_grams ? 'Loose' : l.product.unit_label}</small></span>
                  <Stepper line={l} onChange={(q) => setLines((ls) => ls.map((x, k) => (k === i ? { ...x, quantity: q } : x)))} />
                </li>
              ))}
            </ul>
            <PoojaShelf catalog={catalog.data} inList={inList} onAdd={addLine} />
            <AddProduct catalog={catalog.data} onAdd={addLine} />

            <h3 className="h4 extras-title">{tx('write_own')} <span className="muted small">{tx('write_hint')}</span></h3>
            <textarea className="write-list" rows={5} maxLength={3000} value={written} onChange={(e) => setWritten(e.target.value)}
              aria-label={tx('write_own')} placeholder={'e.g.\nBanti poolu 2 kg\nMalle poolu 10 mura\nTamalapaku 50\nKobbari kayalu 11'} />
            {writtenItems.length > 0 && <p className="muted small">{tx('n_written', writtenItems.length)}</p>}

            <h3 className="h4 extras-title">{tx('anything_else')} <span className="muted small">{tx('anything_hint')}</span></h3>
            {extras.map((x, i) => (
              <div key={i} className="extra-row">
                <input aria-label="Item" value={x.name} maxLength={80} placeholder={tx('item_ph')} onChange={(e) => setExtras((es) => es.map((y, k) => (k === i ? { ...y, name: e.target.value } : y)))} />
                <input aria-label="How many" value={x.quantity} maxLength={40} placeholder={tx('how_many')} onChange={(e) => setExtras((es) => es.map((y, k) => (k === i ? { ...y, quantity: e.target.value } : y)))} />
                <button type="button" className="icon-btn" aria-label="Remove" onClick={() => setExtras((es) => es.filter((_, k) => k !== i))}>✕</button>
              </div>
            ))}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExtras((es) => [...es, { name: '', quantity: '' }])}>{tx('add_another')}</button>
            <label className="field note-field"><span>{tx('note_team')}</span>
              <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx(custom ? 'note_ph_custom' : 'note_ph_pooja')} />
            </label>
          </section>

          <SamagriBox listSlug={slug} catalog={catalog.data} />

          <fieldset className="checkout-steps" disabled={!user}>
            <section className="card pad">
              <h2 className="h3"><span className="num-badge">2</span> {tx('where')}</h2>
              <div className="addr-choices">
                {(addrs.data || []).map((a) => (
                  <label key={a.id} className={`addr-choice ${addressId === a.id ? 'on' : ''}`}>
                    <input type="radio" name="pooja-addr" checked={addressId === a.id} onChange={() => setAddressId(a.id)} />
                    <span><strong>{a.label}</strong> · {a.contact_name}<br /><small className="muted">{a.line1}{a.landmark ? `, ${a.landmark}` : ''}, {a.city} {a.pincode}</small>
                      {!a.serviceable_city && <><br /><small className="error-text">{tx('no_service')}</small></>}</span>
                  </label>
                ))}
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setAdding(true)}>{tx('new_address')}</button>
              </div>
            </section>

            <section className="card pad">
              <h2 className="h3"><span className="num-badge">3</span> {tx('date_time')}</h2>
              <p className="notice-note">{tx('from_tomorrow')}</p>
              <div className="date-chips" role="radiogroup" aria-label="Pooja date">
                {days.map((d, i) => (
                  <button key={d} type="button" role="radio" aria-checked={date === d} className={`chip ${date === d ? 'chip-on' : ''}`} onClick={() => setDate(d)}>
                    {i === 0 ? (tx.te ? 'రేపు' : 'Tomorrow') : dayText(d)}
                  </button>
                ))}
              </div>
              <div className="slot-list" role="radiogroup" aria-label="Time">
                {lists.data.slots.map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={slot === s} className={`slot ${slot === s ? 'on' : ''}`} onClick={() => setSlot(s)}>
                    <strong>{s}</strong><small>{dayText(date)}</small>
                  </button>
                ))}
              </div>
            </section>
          </fieldset>

          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <div className="send-bar">
            <button className="btn btn-primary btn-lg btn-block" disabled={busy || missing.length > 0} onClick={send}>
              {busy ? tx('sending') : tx('send_list')}
            </button>
            {missing.length > 0 ? <p className="todo-note">{tx('still_needed')} <strong>{missing.join(', ')}</strong></p>
              : <p className="muted small center">{tx('no_payment')}</p>}
          </div>
        </div>
      </div>
      <Modal open={adding} title="New address" onClose={() => setAdding(false)}>
        <AddressForm start={location} onCancel={() => setAdding(false)} onSaved={(a) => { setAdding(false); addrs.reload(); setAddressId(a.id); }} />
      </Modal>
    </>
  );
}

function Stepper({ line, onChange }) {
  const p = line.product;
  const step = stepOf(p);
  const q = line.quantity;
  return (
    <div className="qty qty-sm" role="group" aria-label={`Amount of ${p.name}`}>
      <button type="button" onClick={() => onChange(Math.max(0, q - step))} disabled={q <= 0} aria-label="Less">−</button>
      <span className="qty-value" aria-live="polite">{q > 0 ? qtyText(q, p).replace(/ · .*/, '') : '—'}</span>
      <button type="button" onClick={() => onChange(Math.min(5000, q + step))} aria-label="More">+</button>
    </div>
  );
}

/** Tap-to-add tiles of pooja flowers, garlands, leaves and decoration */
function PoojaShelf({ catalog, inList, onAdd }) {
  const { nameOf, lang } = useStore();
  const tx = useTx();
  const [shelf, setShelf] = useState(SHELVES[0][0]);
  const [open, setOpen] = useState(true);
  const items = useMemo(() => {
    const cat = catalog?.categories.find((c) => c.slug === shelf);
    return cat ? catalog.products.filter((p) => p.category_ids?.includes(cat.id) && !/basket|bouquet/i.test(p.slug)) : [];
  }, [catalog, shelf]);
  return (
    <div className="pooja-shelf">
      <button type="button" className="shelf-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <strong>{tx('add_pooja')}</strong> <span className="muted small">{tx(open ? 'hide' : 'show')}</span>
      </button>
      {open && (
        <>
          <div className="shelf-tabs" role="tablist" aria-label="Pooja items">
            {SHELVES.map(([k, en, te]) => (
              <button key={k} type="button" role="tab" aria-selected={shelf === k} className={`chip chip-sm ${shelf === k ? 'chip-on' : ''}`} onClick={() => setShelf(k)}>{lang === 'te' ? te : en}</button>
            ))}
          </div>
          {!catalog ? <Spinner /> : (
            <ul className="shelf-grid">
              {items.map((p) => {
                const added = inList.has(p.id);
                return (
                  <li key={p.id}>
                    <button type="button" className={`shelf-tile ${added ? 'added' : ''}`} disabled={added} onClick={() => onAdd(p)} aria-label={added ? `${nameOf(p)} is in your list` : `Add ${nameOf(p)}`}>
                      <ProductImage src={p.image_url} alt="" className="shelf-img" />
                      <span className="shelf-name">{nameOf(p)}</span>
                      <span className={`shelf-add ${added ? 'on' : ''}`}>{tx(added ? 'added' : 'add')}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function AddProduct({ catalog, onAdd }) {
  const { nameOf } = useStore();
  const tx = useTx();
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const items = term.length >= 2 ? (catalog?.products || []).filter((p) => `${p.name} ${p.name_te || ''}`.toLowerCase().includes(term)).slice(0, 8) : [];
  return (
    <div className="add-product">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('search_ph')} aria-label={tx('search_ph')} />
      {term.length >= 2 && (
        <ul className="add-results">
          {!items.length ? <li className="muted small">{tx('nothing_found')}</li> : items.map((p) => (
            <li key={p.id}><button type="button" onClick={() => { onAdd(p); setQ(''); }}>+ {nameOf(p)} <small className="muted">{p.unit_grams ? 'Loose' : p.unit_label}</small></button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The price talk (updates by itself every 10 seconds while open)
// ---------------------------------------------------------------------------
export function PriceRequestPage() {
  const { id } = useParams();
  const { user } = useSession();
  const tx = useTx();
  const toast = useToast();
  const req = useData(() => (user ? api.get(`/customer/price-requests/${id}`) : Promise.resolve(null)), [id, user?.id], { pollMs: 10000 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [offer, setOffer] = useState('');
  const [message, setMessage] = useState('');
  const [bargaining, setBargaining] = useState(false);

  if (user === null) return <Navigate to={`/login?next=${encodeURIComponent(`/price-requests/${id}`)}`} replace />;   // undefined = still loading the sign-in
  if (req.error) return <div className="lp"><div className="container page"><div className="alert alert-error">{req.error.message}</div><Link to="/orders" className="btn btn-primary">{tx('my_orders')}</Link></div></div>;
  if (!req.data) return <div className="lp"><div className="container page"><Spinner /></div></div>;
  const r = req.data;
  const open = ['new', 'quoted', 'countered'].includes(r.status);
  const lastTeam = [...r.offers].reverse().find((o) => o.side === 'team');
  const [tone, labelKey] = STATUS[r.status];
  const label = tx(labelKey);
  const day = dayText(r.pooja_date);

  const act = async (path, body, okMsg) => {
    setError(null);
    setBusy(true);
    try {
      req.setData(await api.post(`/customer/price-requests/${r.id}/${path}`, body || {}));
      setBargaining(false); setOffer(''); setMessage('');
      if (okMsg) toast(okMsg, 'success');
    } catch (e) {
      setError(e.message);
      req.reload();
    } finally {
      setBusy(false);
    }
  };
  const offerNum = Number(offer);
  const offerOk = offerNum >= Number(r.min_counter) && offerNum < Number(r.current_amount);

  return (
    <div className="lp">
      <div className="container page talk-page">
        <nav className="crumbs" aria-label="Breadcrumb"><BackBtn to="/orders" /><Link to="/orders">{tx('my_orders')}</Link> › <span>{r.request_no}</span></nav>
        <div className="talk-head card pad">
          <div>
            <h1 className="h2">{r.icon || '🪔'} {r.title}</h1>
            <p className="muted small">{r.request_no} · {day} · {r.time_slot}<br />{r.address.line1}{r.address.landmark ? `, ${r.address.landmark}` : ''}, {r.address.city} {r.address.pincode}</p>
          </div>
          <span className={`talk-status ${tone}`}>{label}</span>
        </div>

        <details className="card pad talk-list">
          <summary><strong>{tx('your_list')}</strong> · {tx('n_items', r.items.length + r.extras.length)}</summary>
          <ul>
            {r.items.map((i) => <li key={i.product_id}>{i.name} {qtyText(i.quantity, i)}</li>)}
            {r.extras.map((x, k) => <li key={`x${k}`}>{x.name}{x.quantity ? ` × ${x.quantity}` : ''}</li>)}
          </ul>
          {r.customer_note && <p className="small muted">📝 {r.customer_note}</p>}
        </details>

        <section className="talk" aria-label="Price talk">
          <div className="bubble shop"><span>{tx('team')}</span>{tx('got_list')}</div>
          {r.offers.map((o) => (
            <div key={o.id} className={`bubble ${o.side === 'team' ? 'shop' : 'customer'} ${o.is_final ? 'final' : ''}`}>
              <span>{tx(o.side === 'team' ? 'team' : 'you')} · {fmtDateTime(o.created_at)}</span>
              <strong className="bubble-amount">{inr(o.amount)}</strong>
              {o.is_final && o.side === 'team' && <em className="final-tag">{tx('final_price')}</em>}
              {o.message && <p>{o.message}</p>}
            </div>
          ))}
        </section>

        {lastTeam && (
          <details className="card pad talk-lines">
            <summary>{tx('see_item_prices')}</summary>
            <table className="lines-table">
              <tbody>
                {lastTeam.lines.map((l, k) => <tr key={k}><td>{l.name}</td><td>× {l.quantity} {l.unit_label}</td><td className="num">{inr(l.quantity * Number(l.unit_price))}</td></tr>)}
                <tr><td colSpan={2}>{tx('delivery')}</td><td className="num">{inr(lastTeam.delivery_fee)}</td></tr>
                {Number(lastTeam.discount) > 0 && <tr className="ok-text"><td colSpan={2}>{tx('discount')}</td><td className="num">− {inr(lastTeam.discount)}</td></tr>}
                <tr className="total"><td colSpan={2}>{tx('price')}</td><td className="num">{inr(lastTeam.amount)}</td></tr>
              </tbody>
            </table>
          </details>
        )}

        <section className="card pad talk-actions">
          {r.status === 'new' && <p className="wait-note">{tx('wait_new')}</p>}
          {r.status === 'countered' && <p className="wait-note">{tx('wait_counter', inr(r.customer_amount))}</p>}

          {r.status === 'quoted' && (
            <>
              <div className="price-now">
                <span>{tx(r.is_final ? 'final_price' : 'our_price')}</span>
                <strong>{inr(r.current_amount)}</strong>
                {r.expires_at && <small className="muted">{tx('valid_until', fmtDateTime(r.expires_at))}</small>}
              </div>
              <button className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={() => act('accept', {}, tx('t_order'))}>{tx('accept_btn', inr(r.current_amount))}</button>
              <p className="muted small center">{tx('cod_on', day, r.time_slot)}</p>
              {r.can_counter ? (
                !bargaining ? (
                  <button className="btn btn-outline btn-block" disabled={busy} onClick={() => setBargaining(true)}>{tx('offer_btn', r.counters_left)}</button>
                ) : (
                  <div className="counter-box">
                    <label className="field"><span>{tx('your_price')}</span>
                      <input inputMode="numeric" value={offer} onChange={(e) => setOffer(e.target.value.replace(/[^\d]/g, ''))} placeholder={`${Number(r.min_counter)} – ${Number(r.current_amount) - 1}`} autoFocus />
                    </label>
                    <p className="small muted">{tx('lowest', inr(r.min_counter), r.counters_left === 1)}</p>
                    <label className="field"><span>{tx('message_opt')}</span><input value={message} maxLength={300} onChange={(e) => setMessage(e.target.value)} placeholder={tx('message_ph')} /></label>
                    <div className="row-gap">
                      <button className="btn btn-primary" disabled={busy || !offerOk} onClick={() => act('counter', { amount: offerNum, message: message.trim() || null }, tx('t_price_sent'))}>{tx('send_amt', offerNum ? inr(offerNum) : '')}</button>
                      <button className="btn btn-ghost" onClick={() => setBargaining(false)}>{tx('back')}</button>
                    </div>
                    {offer && !offerOk && <p className="error-text small">{tx('enter_between', inr(r.min_counter), inr(Number(r.current_amount) - 1))}</p>}
                  </div>
                )
              ) : r.is_final ? <p className="small muted center">{tx('no_more')}</p> : null}
            </>
          )}

          {r.status === 'accepted' && (
            <div className="done-box">
              <p className="ok-text"><strong>{tx('agreed', inr(r.current_amount))}</strong></p>
              <p>{tx('placed_for', r.order_no, day, r.time_slot, r.shop_name)}</p>
              <Link to={`/orders/${r.order_id}`} className="btn btn-primary">{tx('track')}</Link>
            </div>
          )}
          {['cancelled', 'declined', 'expired'].includes(r.status) && (
            <div className="done-box">
              <p><strong>{label}</strong>{r.close_reason ? ` — ${r.close_reason}` : ''}</p>
              <Link to={r.template_slug ? '/category/god-seasonal-flowers' : '/pooja/custom'} className="btn btn-primary">{tx('send_new')}</Link>
            </div>
          )}
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {open && (
            <button className="btn btn-danger-ghost btn-sm cancel-link" disabled={busy} onClick={() => window.confirm(tx('cancel_confirm')) && act('cancel', { reason: 'Cancelled by the customer' }, tx('t_cancelled'))}>
              {tx('cancel_req')}
            </button>
          )}
        </section>
      </div>
    </div>
  );
}

/** "Price requests" on My orders */
export function PriceRequestList() {
  const { user } = useSession();
  const tx = useTx();
  const list = useData(() => (user ? api.get('/customer/price-requests') : Promise.resolve([])), [user?.id], { pollMs: 20000 });
  const items = list.data || [];
  if (!items.length) return null;
  return (
    <div className="lp lp-inline">
      <section className="price-req-list">
        <h2 className="h3">{tx('price_requests')}</h2>
        <div className="stack">
          {items.map((r) => {
            const [tone, labelKey] = STATUS[r.status];
            return (
              <Link key={r.id} to={`/price-requests/${r.id}`} className="card order-row-main pr-row">
                <div className="order-row-top"><strong>{r.icon || '🪔'} {r.title}</strong><span className={`talk-status ${tone}`}>{tx(labelKey)}</span></div>
                <p className="muted small">{r.request_no} · {dayText(r.pooja_date)} · {r.time_slot}
                  {r.current_amount ? <> · <strong>{r.is_final ? '🔒 ' : ''}{inr(r.current_amount)}</strong></> : null}
                  {r.order_no ? <> · {tx('order_no', r.order_no)}</> : null}</p>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
