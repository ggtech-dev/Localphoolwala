// "Get a price for your pooja / event": the customer makes a list, the shop sends a price,
// the customer may bargain (2 counter-offers, not below 70 %), and accepting places the order.
// Only for God's poojas (God's Seasonal Flowers page) and Events — normal shopping keeps fixed prices.
import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../store.jsx';
import { useFetch, Spinner, ErrorBox, Empty, SignInForm, ProductImage } from '../components.jsx';
import { inr, fmtDate, fmtDateTime, qtyText, dayLabel } from '../format.js';

const EVENT_TYPES = ['Wedding', 'Engagement', 'Gruhapravesam', 'Naming ceremony (Barasala)', 'Temple pooja', 'Festival', 'Birthday / function', 'Other pooja or event'];
// Each event: its icon and which item shelves to show first (wedding things for a wedding, not only pooja flowers)
const EVENT_INFO = {
  Wedding: ['💍', ['wedding', 'decor', 'garlands', 'bouquets', 'loose', 'fruits']],
  Engagement: ['💐', ['wedding', 'bouquets', 'garlands', 'decor', 'loose', 'fruits']],
  Gruhapravesam: ['🏠', ['functions', 'decor', 'loose', 'garlands', 'leaves', 'fruits']],
  'Naming ceremony (Barasala)': ['👶', ['functions', 'decor', 'garlands', 'loose', 'fruits']],
  'Temple pooja': ['🛕', ['temple', 'loose', 'garlands', 'leaves', 'fruits']],
  Festival: ['🪔', ['festival', 'loose', 'garlands', 'leaves', 'decor', 'fruits']],
  'Birthday / function': ['🎂', ['functions', 'bouquets', 'decor', 'garlands', 'fruits']],
  'Other pooja or event': ['✏️', ['loose', 'garlands', 'temple', 'leaves', 'decor', 'fruits']],
};
const POOJA_SHELVES = ['loose', 'garlands', 'temple', 'leaves', 'fruits'];
const EVENT_EXTRAS = ['Mandap decoration', 'Stage backdrop', 'Entrance toran', 'Car decoration', 'Bridal hair flowers (jada)', 'Welcome garlands', 'Fruit trays', 'Padi (steps) decoration'];
// Words on the pooja / event price screens: [English, Telugu]. Chosen by the language button.
const TX = {
  st_new: ['Waiting for the shop’s price', 'షాప్ ధర కోసం వేచి ఉంది'],
  st_quoted: ['Shop sent a price', 'షాప్ ధర పంపింది'],
  st_countered: ['Waiting for the shop to answer', 'షాప్ జవాబు కోసం వేచి ఉంది'],
  st_accepted: ['Order placed', 'ఆర్డర్ అయింది'],
  st_cancelled: ['Cancelled', 'క్యాన్సిల్ అయింది'],
  st_declined: ['Shop declined', 'షాప్ తీసుకోలేదు'],
  st_expired: ['Expired', 'గడువు ముగిసింది'],
  my_orders: ['My orders', 'నా ఆర్డర్లు'],
  your_list: ['Your list', 'మీ లిస్ట్'],
  n_items: [(k) => `${k} items`, (k) => `${k} వస్తువులు`],
  shop: ['🌼 Shop', '🌼 షాప్'],
  you: ['🙂 You', '🙂 మీరు'],
  got_list: ['We have your list. We will send a price soon.', 'మీ లిస్ట్ అందింది. త్వరలో ధర పంపుతాం.'],
  final_price: ['🔒 Final price', '🔒 ఫైనల్ ధర'],
  see_item_prices: ['See the shop’s item prices', 'ఒక్కో వస్తువు ధర చూడండి'],
  deco_delivery: ['Decoration / delivery', 'డెకరేషన్ / డెలివరీ'],
  discount: ['Discount', 'తగ్గింపు'],
  price: ['Price', 'ధర'],
  wait_new: ['⏳ The shop is checking your list. You will see the price here — this page updates by itself.', '⏳ షాప్ మీ లిస్ట్ చూస్తోంది. ధర ఇక్కడే కనిపిస్తుంది — ఈ పేజీ దానంతట అదే అప్‌డేట్ అవుతుంది.'],
  wait_counter: [(a) => <>⏳ You offered <strong>{a}</strong>. Waiting for the shop to answer…</>, (a) => <>⏳ మీరు <strong>{a}</strong> చెప్పారు. షాప్ జవాబు కోసం వేచి ఉంది…</>],
  shop_price: ['Shop’s price', 'షాప్ ధర'],
  valid_until: [(d) => `Valid until ${d}`, (d) => `${d} వరకు ఉంటుంది`],
  accept_btn: [(a) => `✅ Accept ${a} & place order`, (a) => `✅ ${a}కి ఒప్పుకుని ఆర్డర్ చేయండి`],
  cod_on: [(d, sl) => `Cash on delivery · ${d}, ${sl}`, (d, sl) => `డెలివరీ సమయంలో క్యాష్ · ${d}, ${sl}`],
  offer_btn: [(k) => `💬 Offer my price (${k} ${k === 1 ? 'chance' : 'chances'} left)`, (k) => `💬 నా ధర చెప్పండి (ఇంకా ${k} ${k === 1 ? 'అవకాశం' : 'అవకాశాలు'})`],
  your_price: ['Your price (₹)', 'మీ ధర (₹)'],
  lowest: [
    (a, last) => <>Lowest you can offer: <strong>{a}</strong> (70 % of the shop’s price). {last ? 'This is your last offer — after it the shop sends a final price.' : ''}</>,
    (a, last) => <>మీరు చెప్పగల తక్కువ ధర: <strong>{a}</strong> (షాప్ ధరలో 70 %). {last ? 'ఇది మీ చివరి అవకాశం — తర్వాత షాప్ ఫైనల్ ధర పంపుతుంది.' : ''}</>,
  ],
  message_opt: ['Message (optional)', 'మెసేజ్ (కావాలంటే)'],
  message_ph: ['e.g. Regular customer, please reduce', 'ఉదా: రెగ్యులర్ కస్టమర్, కొంచెం తగ్గించండి'],
  send_amt: [(a) => (a ? `Send ${a}` : 'Send my price'), (a) => (a ? `${a} పంపండి` : 'నా ధర పంపండి')],
  back: ['Back', 'వెనక్కి'],
  enter_between: [(a, b) => `Enter between ${a} and ${b}`, (a, b) => `${a} నుండి ${b} మధ్య టైప్ చేయండి`],
  no_more: ['This is the final price — no more bargaining.', 'ఇది ఫైనల్ ధర — ఇక బేరం లేదు.'],
  slot_full: [(d) => `That time is full now. Choose another time on ${d}:`, (d) => `ఆ సమయం ఇప్పుడు నిండిపోయింది. ${d}న వేరే సమయం ఎంచుకోండి:`],
  choose: ['Choose', 'ఎంచుకోండి'],
  agreed: [(a) => `✅ Price agreed: ${a}`, (a) => `✅ ధర ఖరారైంది: ${a}`],
  placed_for: [
    (no, d, sl) => <>Your order <strong>{no}</strong> is placed for {d}, {sl}. Pay cash on delivery.</>,
    (no, d, sl) => <>మీ ఆర్డర్ <strong>{no}</strong> {d}, {sl}కి బుక్ అయింది. డెలివరీ సమయంలో క్యాష్ కట్టండి.</>,
  ],
  track: ['Track my order →', 'నా ఆర్డర్ చూడండి →'],
  send_new: ['Send a new list', 'కొత్త లిస్ట్ పంపండి'],
  cancel_confirm: ['Cancel this price request? No order will be placed.', 'ఈ ధర రిక్వెస్ట్ క్యాన్సిల్ చేయాలా? ఏ ఆర్డర్ బుక్ అవ్వదు.'],
  cancel_req: ['Cancel request', 'రిక్వెస్ట్ క్యాన్సిల్ చేయండి'],
  t_order: ['Order placed! 🌼', 'ఆర్డర్ అయింది! 🌼'],
  t_price_sent: ['Your price was sent', 'మీ ధర పంపాం'],
  t_cancelled: ['Request cancelled', 'రిక్వెస్ట్ క్యాన్సిల్ అయింది'],
  t_list_sent: ['Sent! The shop will send you a price.', 'పంపాం! షాప్ మీకు ధర పంపుతుంది.'],
  price_requests: ['🪔 Price requests', '🪔 ధర రిక్వెస్ట్‌లు'],
  order_no: [(o) => `order ${o}`, (o) => `ఆర్డర్ ${o}`],
  // cards
  items_ready: [(k) => `${k} items ready · change anything`, (k) => `${k} వస్తువులు రెడీ · ఏదైనా మార్చవచ్చు`],
  get_price: ['Get your price →', 'మీ ధర తెలుసుకోండి →'],
  custom_title: ['Wedding, function or other pooja', 'పెళ్లి, శుభకార్యం లేదా ఇతర పూజ'],
  custom_sub: ['Make your own list — flowers, fruits, decoration', 'మీ సొంత లిస్ట్ — పూలు, పండ్లు, డెకరేషన్'],
  make_list: ['Make a list →', 'లిస్ట్ చేయండి →'],
  // the list form
  events_bulk: ['Events & bulk', 'వేడుకలు & బల్క్'],
  sign_in_send: ['Sign in to send your list', 'లిస్ట్ పంపడానికి సైన్ ఇన్ చేయండి'],
  what_for: ['What is it for?', 'దేని కోసం?'],
  event_name: ['Name of the pooja / event *', 'పూజ / వేడుక పేరు *'],
  change_amounts: ['Change the amounts with − / +. Set an item to 0 to leave it out.', '− / + తో మోతాదు మార్చండి. వద్దనుకుంటే 0 చేయండి.'],
  fruit: ['Fruit', 'పండు'],
  flower: ['Flower', 'పువ్వు'],
  write_own: ['✍️ Or write your own list', '✍️ లేదా మీ లిస్ట్ మీరే రాయండి'],
  write_hint: ['(one item per line — the shop reads it and adds the price)', '(ఒక్కో లైన్‌లో ఒక్కో వస్తువు — షాప్ చదివి ధర చెబుతుంది)'],
  n_written: [(k) => `${k} item${k > 1 ? 's' : ''} written`, (k) => `${k} వస్తువులు రాశారు`],
  anything_else: ['Anything else?', 'ఇంకా ఏమైనా?'],
  anything_hint: ['(decoration, coconuts, camphor …)', '(డెకరేషన్, కొబ్బరికాయలు, కర్పూరం …)'],
  item_ph: ['Item, e.g. Ghee coconut', 'వస్తువు, ఉదా: కొబ్బరికాయ'],
  how_many: ['How many', 'ఎన్ని'],
  add_another: ['+ Add another item', '+ ఇంకో వస్తువు'],
  note_shop: ['Note for the shop', 'షాప్‌కి నోట్'],
  note_ph_custom: ['Number of guests, colours, decoration ideas…', 'అతిథుల సంఖ్య, రంగులు, డెకరేషన్ ఆలోచనలు…'],
  note_ph_pooja: ['e.g. 18 steps, 6 swamis, padi decoration at 6 PM', 'ఉదా: 18 మెట్లు, 6 స్వాములు, సాయంత్రం 6కి పడి డెకరేషన్'],
  where: ['Where', 'ఎక్కడ'],
  date_time: ['Pooja date & time', 'పూజ తేదీ & సమయం'],
  from_tomorrow: [
    (h) => <>⏰ Pooja orders are delivered <strong>from tomorrow onwards</strong>{h > 0 ? ` — the shop needs at least ${h} hours to prepare` : ''}.</>,
    (h) => <>⏰ పూజ ఆర్డర్లు <strong>రేపటి నుండి</strong> డెలివరీ అవుతాయి{h > 0 ? ` — సిద్ధం చేయడానికి షాప్‌కి కనీసం ${h} గంటలు కావాలి` : ''}.</>,
  ],
  enter_pin: ['Enter your pincode above to see dates.', 'తేదీలు చూడడానికి పైన పిన్‌కోడ్ టైప్ చేయండి.'],
  day_closed: [' · closed', ' · సెలవు'],
  too_soon: [' · too soon', ' · చాలా త్వరగా'],
  checking_times: ['Checking times…', 'సమయాలు చూస్తున్నాం…'],
  available: ['Available', 'ఖాళీ ఉంది'],
  sending: ['Sending…', 'పంపుతున్నాం…'],
  send_list: ['📨 Send my list — get the price', '📨 నా లిస్ట్ పంపండి — ధర తెలుసుకోండి'],
  still_needed: ['⚠ Still needed:', '⚠ ఇంకా కావాలి:'],
  m_sign_in: ['sign in', 'సైన్ ఇన్'],
  m_one_item: ['at least one item', 'కనీసం ఒక వస్తువు'],
  m_shorter: ['a shorter written list (40 lines at most)', 'చిన్న లిస్ట్ (40 లైన్ల లోపు)'],
  m_event_name: ['name of the pooja / event', 'పూజ / వేడుక పేరు'],
  m_address: ['address with 6-digit pincode', '6 అంకెల పిన్‌కోడ్‌తో అడ్రస్'],
  m_mobile: ['contact mobile', 'కాంటాక్ట్ మొబైల్'],
  m_slot: ['date and time', 'తేదీ, సమయం'],
  no_payment: ['No payment now. You only order if you accept the price.', 'ఇప్పుడు డబ్బు కట్టనవసరం లేదు. ధర ఒప్పుకుంటేనే ఆర్డర్ అవుతుంది.'],
  // shelf + search
  add_pooja: ['➕ Add pooja flowers & fruits', '➕ పూజ పూలు & పండ్లు జోడించండి'],
  add_for: [(e) => `➕ Add flowers & decoration for the ${e}`, (e) => `➕ ${e} కోసం పూలు & డెకరేషన్ జోడించండి`],
  pick_event: ['What is it for? Tap one', 'దేని కోసం? ఒకటి నొక్కండి'],
  sh_wedding: ['💍 Wedding & occasions', '💍 పెళ్లి & సందర్భాలు'],
  sh_functions: ['🎊 Functions', '🎊 శుభకార్యాలు'],
  sh_decor: ['🏮 Decoration', '🏮 డెకరేషన్'],
  sh_bouquets: ['💐 Bouquets', '💐 బొకేలు'],
  sh_festival: ['🪔 Festival', '🪔 పండుగ'],
  hide: ['Hide ▲', 'దాచండి ▲'],
  show: ['Show ▼', 'చూపించండి ▼'],
  sh_loose: ['🌸 Loose flowers', '🌸 విడి పూలు'],
  sh_garlands: ['🌼 Garlands', '🌼 దండలు'],
  sh_temple: ['🛕 Temple flowers', '🛕 గుడి పూలు'],
  sh_leaves: ['🌿 Leaves', '🌿 ఆకులు'],
  sh_fruits: ['🍎 Fruits', '🍎 పండ్లు'],
  added: ['✓ Added', '✓ జోడించారు'],
  add: ['+ Add', '+ జోడించు'],
  search_ph: ['🔍 Add more flowers or fruits — type a name', '🔍 ఇంకా పూలు / పండ్లు — పేరు టైప్ చేయండి'],
  searching: ['Searching…', 'వెతుకుతున్నాం…'],
  nothing_found: ['Nothing found — add it under “Anything else?”', 'దొరకలేదు — “ఇంకా ఏమైనా?”లో రాయండి'],
  // address
  saved: ['Saved', 'సేవ్ చేసినది'],
  new_address: ['+ New address', '+ కొత్త అడ్రస్'],
  a_name: ['Contact name *', 'పేరు *'],
  a_mobile: ['Contact mobile *', 'మొబైల్ *'],
  a_line1: ['House no., street, area / temple *', 'ఇంటి నం., వీధి, ఏరియా / గుడి *'],
  a_landmark: ['Landmark', 'ల్యాండ్‌మార్క్'],
  a_landmark_ph: ['Near temple, opp. bus stop…', 'గుడి దగ్గర, బస్ స్టాప్ ఎదురుగా…'],
  a_city: ['City *', 'ఊరు *'],
  a_pincode: ['Pincode *', 'పిన్‌కోడ్ *'],
  a_pin_bad: ['Pincode must be 6 digits', 'పిన్‌కోడ్ 6 అంకెలు ఉండాలి'],
  a_we_deliver: ['We deliver to — tap your area:', 'మేము డెలివరీ చేసే ఏరియాలు — మీ ఏరియా నొక్కండి:'],
  loc_added: ['📍 Exact location added ✓', '📍 సరైన లొకేషన్ జోడించాం ✓'],
  remove: ['Remove', 'తీసేయండి'],
  locating: ['Finding your location…', 'మీ లొకేషన్ వెతుకుతున్నాం…'],
  use_loc: ['📍 Use my current location (if you are at the pooja place)', '📍 నా ప్రస్తుత లొకేషన్ వాడండి (మీరు పూజ జరిగే చోట ఉంటే)'],
  loc_none: ['This phone cannot share location — please type a landmark.', 'ఈ ఫోన్ లొకేషన్ ఇవ్వలేదు — ల్యాండ్‌మార్క్ టైప్ చేయండి.'],
  loc_blocked: ['Location permission was blocked. Allow it in the browser settings and tap again.', 'లొకేషన్ అనుమతి ఆపేశారు. బ్రౌజర్ సెట్టింగ్స్‌లో అనుమతించి మళ్ళీ నొక్కండి.'],
  loc_failed: ['Could not find your location. Turn on GPS and tap again.', 'మీ లొకేషన్ దొరకలేదు. GPS ఆన్ చేసి మళ్ళీ నొక్కండి.'],
};
// Event types: the English name is sent to the shop, the label follows the language
const EVENT_TE = {
  Wedding: 'పెళ్లి', Engagement: 'నిశ్చితార్థం', Gruhapravesam: 'గృహప్రవేశం', 'Naming ceremony (Barasala)': 'బారసాల',
  'Temple pooja': 'గుడి పూజ', Festival: 'పండుగ', 'Birthday / function': 'పుట్టినరోజు / శుభకార్యం', 'Other pooja or event': 'ఇతర పూజ లేదా వేడుక',
};
function useTx() {
  const { lang } = useApp();
  const i = lang === 'te' ? 1 : 0;
  const tx = (key, ...args) => { const v = TX[key][i]; return typeof v === 'function' ? v(...args) : v; };
  tx.te = i === 1;
  return tx;
}

const EMPTY_ADDRESS = { contact_name: '', contact_phone: '', line1: '', line2: '', landmark: '', city: 'Siddipet', pincode: '', latitude: null, longitude: null, location_accuracy_m: null };
const STATUS = {
  new: ['wait', 'st_new'],
  quoted: ['you', 'st_quoted'],
  countered: ['wait', 'st_countered'],
  accepted: ['done', 'st_accepted'],
  cancelled: ['off', 'st_cancelled'],
  declined: ['off', 'st_declined'],
  expired: ['off', 'st_expired'],
};

// ---------------------------------------------------------------------------
// Bargaining explained in BOTH languages (the chosen language first), so nobody is unsure how it works
// ---------------------------------------------------------------------------
export const BARGAIN_TEXT = {
  flow: {
    en: <>Make your list → the shop sends a price → <strong>you can bargain</strong> → accept and your order is placed. Cash on delivery.</>,
    te: <>లిస్ట్ చేయండి → షాప్ ధర పంపుతుంది → <strong>మీరు బేరం చేయవచ్చు</strong> → ఒప్పుకుంటే ఆర్డర్ అవుతుంది. డెలివరీ సమయంలో క్యాష్.</>,
  },
  more: { en: 'How does bargaining work? See full details', te: 'బేరం ఎలా చేయాలి? పూర్తి వివరాలు చూడండి' },
  steps: [
    {
      en: ['Send your list', 'Flowers, fruits, garlands, decoration — with the date and place. No payment now.'],
      te: ['మీ లిస్ట్ పంపండి', 'పూలు, పండ్లు, దండలు, డెకరేషన్ — తేదీ, ప్రదేశంతో. ఇప్పుడు డబ్బు కట్టనవసరం లేదు.'],
    },
    {
      en: ['The shop sends a price', 'Usually within a few hours. You see the price of every item in My orders. The price is open for 48 hours.'],
      te: ['షాప్ ధర పంపుతుంది', 'సాధారణంగా కొన్ని గంటల్లో. ప్రతి వస్తువు ధర “నా ఆర్డర్లు”లో కనిపిస్తుంది. ఆ ధర 48 గంటలు ఉంటుంది.'],
    },
    {
      en: ['Bargain if you like — 2 times', 'Tap “Offer my price” and type your price. Lowest you can offer is 70 % of the shop’s price — e.g. shop price ₹10,000 → you can offer ₹7,000 or more.'],
      te: ['కావాలంటే బేరం చేయండి — 2 సార్లు', '“నా ధర చెప్పండి” నొక్కి మీ ధర టైప్ చేయండి. షాప్ ధరలో 70 % కంటే తక్కువ చెప్పలేరు — ఉదా: షాప్ ధర ₹10,000 అయితే ₹7,000 లేదా ఎక్కువ చెప్పవచ్చు.'],
    },
    {
      en: ['The shop answers', 'The shop agrees to your price or sends a new one. 🔒 “Final price” means no more bargaining — only accept or cancel.'],
      te: ['షాప్ జవాబు ఇస్తుంది', 'షాప్ మీ ధరకు ఒప్పుకుంటుంది, లేదా కొత్త ధర పంపుతుంది. 🔒 “ఫైనల్ ధర” అంటే ఇక బేరం ఉండదు — ఒప్పుకోవచ్చు లేదా క్యాన్సిల్ చేయవచ్చు.'],
    },
    {
      en: ['Accept → your order is placed', 'Tap “Accept” and the order is booked at that price. Pay cash on delivery. Don’t like the price? Cancel — nothing is booked, nothing to pay.'],
      te: ['ఒప్పుకోండి → ఆర్డర్ అవుతుంది', '“ఒప్పుకుని ఆర్డర్ చేయండి” నొక్కితే ఆ ధరకు ఆర్డర్ బుక్ అవుతుంది. డెలివరీ సమయంలో క్యాష్ కట్టండి. ధర నచ్చలేదా? క్యాన్సిల్ చేయండి — ఏమీ బుక్ అవ్వదు, ఏమీ కట్టనవసరం లేదు.'],
    },
  ],
};

/** Shows a text in the chosen language, with the other language underneath (smaller). */
export function Bi({ text, as: Tag = 'span', className = '' }) {
  const { lang } = useApp();
  const [first, second] = lang === 'te' ? ['te', 'en'] : ['en', 'te'];
  return (
    <Tag className={`bi ${className}`}>
      <span lang={first}>{text[first]}</span>
      <span className="bi-2" lang={second}>{text[second]}</span>
    </Tag>
  );
}

/** One-line flow + "See full details" that opens every bargaining step, in both languages. */
export function BargainGuide({ open = false }) {
  const { lang } = useApp();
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
// Cards: shown on the God's Seasonal Flowers page and on the Events page
// ---------------------------------------------------------------------------
export function PoojaCards({ categorySlug, withCustom = false, heading }) {
  const { nameOf, lang } = useApp();
  const tx = useTx();
  const lists = useFetch('/pooja-lists');
  const shown = (lists.data || []).filter((l) => !categorySlug || l.category_slug === categorySlug);
  if (!shown.length && !withCustom) return null;
  return (
    <section className="pooja-cards" aria-label="Get a price">
      {heading && <h2 className="section-title">{typeof heading === 'string' ? heading : <Bi text={heading} />}</h2>}
      <BargainGuide />
      <div className="pooja-grid">
        {shown.map((l) => (
          <Link key={l.id} to={`/pooja/${l.slug}`} className="pooja-card">
            <span className="pooja-icon" aria-hidden="true">{l.icon}</span>
            <span className="pooja-text">
              <strong>{nameOf(l)}</strong>
              {lang !== 'te' && l.name_te && <span className="pooja-te" lang="te">{l.name_te}</span>}
              <small>{tx('items_ready', l.products.length)}</small>
            </span>
            <span className="pooja-go">{tx('get_price')}</span>
          </Link>
        ))}
        {withCustom && (
          <Link to="/pooja/custom" className="pooja-card pooja-card-custom">
            <span className="pooja-icon" aria-hidden="true">📝</span>
            <span className="pooja-text">
              <strong>{tx('custom_title')}</strong>
              <small>{tx('custom_sub')}</small>
            </span>
            <span className="pooja-go">{tx('make_list')}</span>
          </Link>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Make the list and send it
// ---------------------------------------------------------------------------
export function PoojaRequestPage() {
  const { slug } = useParams();
  const custom = slug === 'custom';
  const { customer, authReady, config, nameOf, notify } = useApp();
  const tx = useTx();
  const navigate = useNavigate();
  const lists = useFetch('/pooja-lists');
  const tpl = custom ? null : (lists.data || []).find((l) => l.slug === slug);
  const notice = tpl?.min_notice_hours ?? 24;

  const [lines, setLines] = useState(null); // [{product, quantity}]
  const [extras, setExtras] = useState([]);
  const [written, setWritten] = useState(''); // the customer's own list, one item per line
  const [eventType, setEventType] = useState(() => {
    const want = new URLSearchParams(window.location.search).get('event');
    return EVENT_TYPES.find((x) => x.toLowerCase() === String(want || '').toLowerCase()) || EVENT_TYPES[0];
  });
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(null);
  const [slotId, setSlotId] = useState(null);
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (lines || (!custom && !tpl)) return;
    setLines(custom ? [] : tpl.products.map((p) => ({ product: p, quantity: Number(p.quantity) })));
  }, [tpl, custom, lines]);
  useEffect(() => {
    if (customer && !address.contact_name) setAddress((a) => ({ ...a, contact_name: customer.name || '', contact_phone: customer.phone || '' }));
  }, [customer]); // eslint-disable-line react-hooks/exhaustive-deps

  const pincodeOk = /^\d{6}$/.test(address.pincode);
  const dates = useFetch(pincodeOk ? `/delivery/dates?pincode=${address.pincode}&lead_hours=${notice}` : null);
  const options = useFetch(pincodeOk && date ? `/delivery/options?pincode=${address.pincode}&date=${date}&lead_hours=${notice}` : null);
  // Start on the first day the shop can prepare it
  // Big poojas are delivered from tomorrow onwards — never today
  const poojaDays = (dates.data || []).filter((d) => config && d.date > config.today);
  useEffect(() => {
    const first = poojaDays.find((d) => d.available);
    const cur = poojaDays.find((d) => d.date === date);
    if (first && (!date || !cur || cur.available === false)) { setDate(first.date); setSlotId(null); }
  }, [dates.data, config]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!custom && lists.data && !tpl) return <div className="container page"><Empty title="This pooja list is not available"><Link to="/event-planner" className="btn btn-primary">See all</Link></Empty></div>;
  if (!lines || !config) return <div className="container page"><Spinner /></div>;

  const chosen = lines.filter((l) => l.quantity > 0);
  const writtenItems = written.split('\n').map((s) => s.trim().replace(/^(\d{1,2}[.)]\s*|[-•*]\s*)/, '').trim()).filter((s) => s.length >= 2)
    .map((s) => ({ name: s.slice(0, 80), quantity: '' }));
  const allExtras = [...extras.filter((x) => x.name.trim().length >= 2).map((x) => ({ name: x.name.trim(), quantity: x.quantity.trim() })), ...writtenItems];
  const inList = new Set(lines.map((l) => l.product.product_id));
  const addLine = (p) => setLines((ls) => (ls.some((x) => x.product.product_id === p.product_id) ? ls : [...ls, { product: p, quantity: Number(p.min_qty) || 1 }]));
  const missing = [];
  if (!customer) missing.push(tx('m_sign_in'));
  if (!chosen.length && !allExtras.length) missing.push(tx('m_one_item'));
  if (allExtras.length > 40) missing.push(tx('m_shorter'));
  if (custom && eventType === 'Other pooja or event' && title.trim().length < 3) missing.push(tx('m_event_name'));
  if (!address.line1 || !pincodeOk) missing.push(tx('m_address'));
  if (!/^[6-9]\d{9}$/.test(String(address.contact_phone).replace(/^\+?91/, ''))) missing.push(tx('m_mobile'));
  if (!slotId) missing.push(tx('m_slot'));

  const send = async () => {
    setError(null);
    setBusy(true);
    try {
      const r = await api('/me/price-requests', {
        method: 'POST',
        body: {
          template_id: tpl?.id || null,
          title: custom ? (eventType === 'Other pooja or event' ? title.trim() : eventType) : tpl.name,
          items: chosen.map((l) => ({ product_id: l.product.product_id, quantity: l.quantity })),
          extras: allExtras,
          date, slot_id: slotId,
          address: { ...address, contact_phone: String(address.contact_phone).replace(/^\+?91/, '') },
          note: note.trim() || undefined,
        },
      });
      notify(tx('t_list_sent'));
      navigate(`/price-requests/${r.id}`, { replace: true });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container page pooja-page">
      <nav className="crumbs" aria-label="Breadcrumb">
        {custom ? <Link to="/event-planner">{tx('events_bulk')}</Link> : <Link to="/flowers/god-seasonal-flowers">God's Seasonal Flowers</Link>} › <span>{custom ? tx('your_list') : nameOf(tpl)}</span>
      </nav>
      <div className="page-head">
        <h1>{custom ? <Bi text={{ en: `${EVENT_INFO[eventType][0]} Your ${eventType === 'Other pooja or event' ? 'pooja / event' : eventType.toLowerCase()} list`, te: `${EVENT_INFO[eventType][0]} మీ ${eventType === 'Other pooja or event' ? 'పూజ / వేడుక' : EVENT_TE[eventType]} లిస్ట్` }} /> : `${tpl.icon} ${nameOf(tpl)}`}</h1>
        {custom
          ? <Bi as="p" className="muted" text={{ en: 'Add flowers, fruits and decoration. The shop sends a price — you can bargain before you order.', te: 'పూలు, పండ్లు, డెకరేషన్ జోడించండి. షాప్ ధర పంపుతుంది — ఆర్డర్ చేసే ముందు మీరు బేరం చేయవచ్చు.' }} />
          : <p className="muted">{tpl.description}</p>}
      </div>
      <BargainGuide />

      {!authReady ? <Spinner /> : !customer && (
        <section className="card pad"><h2 className="h3">{tx('sign_in_send')}</h2><SignInForm compact /></section>
      )}

      <section className="card pad">
        <h2 className="h3"><span className="num-badge">1</span> {tx('your_list')}</h2>
        {custom && (
          <div className="form-grid">
            <div className="field event-pick-field">
              <span id="event-pick-label">{tx('pick_event')}</span>
              <div className="event-pick" role="radiogroup" aria-labelledby="event-pick-label">
                {EVENT_TYPES.map((x) => (
                  <button key={x} type="button" role="radio" aria-checked={eventType === x} className={`event-tile${eventType === x ? ' on' : ''}`} onClick={() => setEventType(x)}>
                    <span className="event-tile-icon" aria-hidden="true">{EVENT_INFO[x][0]}</span>
                    <span className="event-tile-name">{tx.te ? EVENT_TE[x] || x : x.replace('Gruhapravesam', 'Gruha­pravesam')}</span>
                  </button>
                ))}
              </div>
            </div>
            {eventType === 'Other pooja or event' && <label className="field"><span>{tx('event_name')}</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Bhavani deeksha pooja" /></label>}
          </div>
        )}
        {lines.length > 0 && <p className="muted small">{tx('change_amounts')}</p>}
        <ul className="pooja-list">
          {lines.map((l, i) => (
            <li key={l.product.product_id} className={l.quantity > 0 ? '' : 'off'}>
              <ProductImage src={l.product.image_url} alt="" className="pooja-thumb" />
              <span className="pooja-name">{nameOf(l.product)}<small>{tx(l.product.department === 'fruits' ? 'fruit' : 'flower')}{l.product.unit_label ? ` · ${l.product.unit_label}` : ''}</small></span>
              <Stepper line={l} onChange={(q) => setLines((ls) => ls.map((x, k) => (k === i ? { ...x, quantity: q } : x)))} />
            </li>
          ))}
        </ul>
        <PoojaShelf key={custom ? eventType : 'pooja'} inList={inList} onAdd={addLine}
          shelves={custom ? EVENT_INFO[eventType][1] : POOJA_SHELVES}
          heading={custom && !['Temple pooja', 'Other pooja or event'].includes(eventType) ? tx('add_for', tx.te ? EVENT_TE[eventType] : eventType.toLowerCase()) : tx('add_pooja')} />
        <AddProduct onAdd={addLine} />

        <h3 className="h4 extras-title">{tx('write_own')} <span className="muted small">{tx('write_hint')}</span></h3>
        <textarea className="write-list" rows={5} maxLength={3000} value={written} onChange={(e) => setWritten(e.target.value)}
          aria-label={tx('write_own')} placeholder={'e.g.\nBanti poolu 2 kg\nMalle poolu 10 mura\nTamalapaku 50\nKobbari kayalu 11\nAratipandlu 2 dozen'} />
        {writtenItems.length > 0 && <p className="muted small">{tx('n_written', writtenItems.length)}</p>}

        <h3 className="h4 extras-title">{tx('anything_else')} <span className="muted small">{tx('anything_hint')}</span></h3>
        {custom && (
          <div className="chip-row">
            {EVENT_EXTRAS.map((x) => (
              <button key={x} type="button" className="chip chip-sm" disabled={extras.some((e) => e.name === x)} onClick={() => setExtras((es) => [...es, { name: x, quantity: '' }])}>+ {x}</button>
            ))}
          </div>
        )}
        {extras.map((x, i) => (
          <div key={i} className="extra-row">
            <input aria-label="Item" value={x.name} maxLength={80} placeholder={tx('item_ph')} onChange={(e) => setExtras((es) => es.map((y, k) => (k === i ? { ...y, name: e.target.value } : y)))} />
            <input aria-label="How many" value={x.quantity} maxLength={40} placeholder={tx('how_many')} onChange={(e) => setExtras((es) => es.map((y, k) => (k === i ? { ...y, quantity: e.target.value } : y)))} />
            <button type="button" className="icon-btn" aria-label="Remove" onClick={() => setExtras((es) => es.filter((_, k) => k !== i))}>✕</button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExtras((es) => [...es, { name: '', quantity: '' }])}>{tx('add_another')}</button>
        <label className="field note-field"><span>{tx('note_shop')}</span>
          <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx(custom ? 'note_ph_custom' : 'note_ph_pooja')} />
        </label>
      </section>

      <fieldset className="checkout-steps" disabled={!customer}>
        <section className="card pad">
          <h2 className="h3"><span className="num-badge">2</span> {tx('where')}</h2>
          <AddressFields address={address} setAddress={setAddress} />
        </section>

        <section className="card pad">
          <h2 className="h3"><span className="num-badge">3</span> {tx('date_time')}</h2>
          <p className="notice-note">{tx('from_tomorrow', notice)}</p>
          {!pincodeOk ? <p className="muted">{tx('enter_pin')}</p> : (
            <>
              <div className="date-chips" role="radiogroup" aria-label="Pooja date">
                {poojaDays.slice(0, 21).map((d) => (
                  <button key={d.date} type="button" role="radio" aria-checked={date === d.date} className={`chip ${date === d.date ? 'chip-on' : ''}`}
                    disabled={d.closed || d.available === false} onClick={() => { setDate(d.date); setSlotId(null); }}>
                    {dayLabel(d.date, config.today)}{d.closed ? tx('day_closed') : d.available === false ? tx('too_soon') : ''}
                  </button>
                ))}
              </div>
              {options.loading ? <Spinner label={tx('checking_times')} /> : options.data?.area ? (
                <div className="slot-list" role="radiogroup" aria-label="Time">
                  {options.data.slots.map((s) => (
                    <button key={s.id} type="button" role="radio" aria-checked={slotId === s.id} disabled={!s.available} className={`slot ${slotId === s.id ? 'on' : ''}`} onClick={() => setSlotId(s.id)}>
                      <strong>{s.label}</strong><small>{s.available ? tx('available') : s.reason}</small>
                    </button>
                  ))}
                </div>
              ) : options.data && <div className="alert alert-error">{options.data.reason}</div>}
            </>
          )}
        </section>
      </fieldset>

      {error && <ErrorBox message={error} />}
      <div className="send-bar">
        <button className="btn btn-primary btn-lg btn-block" disabled={busy || missing.length > 0} onClick={send}>
          {busy ? tx('sending') : tx('send_list')}
        </button>
        {missing.length > 0 ? <p className="todo-note">{tx('still_needed')} <strong>{missing.join(', ')}</strong></p>
          : <p className="muted small center">{tx('no_payment')}</p>}
      </div>
    </div>
  );
}

function Stepper({ line, onChange }) {
  const p = line.product;
  const step = Number(p.qty_step) || 1;
  const min = Number(p.min_qty) || step;
  const q = line.quantity;
  const down = () => onChange(q - step < min - 1e-9 ? 0 : Math.round((q - step) * 1000) / 1000);
  const up = () => onChange(q < min ? min : Math.round((q + step) * 1000) / 1000);
  return (
    <div className="qty qty-sm" role="group" aria-label={`Amount of ${p.name}`}>
      <button type="button" onClick={down} disabled={q <= 0} aria-label="Less">−</button>
      <span className="qty-value" aria-live="polite">{q > 0 ? qtyText(q, p.unit) : '—'}</span>
      <button type="button" onClick={up} aria-label="More">+</button>
    </div>
  );
}

const toLine = (p) => ({
  product_id: p.id, name: p.name, name_te: p.name_te, unit: p.unit, unit_label: p.unit_label, min_qty: p.min_qty,
  qty_step: p.qty_step, department: p.department, image_url: p.images?.[0]?.url || p.image_url,
});

// Pooja flowers and fruits to pick from, by shelf
const SHELVES = [
  ['loose', 'sh_loose', 'category=loose-flowers'],
  ['garlands', 'sh_garlands', 'category=garlands'],
  ['temple', 'sh_temple', 'category=temple-offerings'],
  ['leaves', 'sh_leaves', 'category=pooja-leaves'],
  ['fruits', 'sh_fruits', 'department=fruits'],
  ['wedding', 'sh_wedding', 'category=weddings'],
  ['functions', 'sh_functions', 'category=functions'],
  ['decor', 'sh_decor', 'category=decorations'],
  ['bouquets', 'sh_bouquets', 'category=bouquets'],
  ['festival', 'sh_festival', 'category=festivals'],
];

/** Tap-to-add tiles of the shop's pooja flowers, garlands, leaves and fruits */
function PoojaShelf({ inList, onAdd, shelves = POOJA_SHELVES, heading }) {
  const { nameOf } = useApp();
  const tx = useTx();
  const [shelf, setShelf] = useState(shelves[0]);
  const [open, setOpen] = useState(true);
  const s = SHELVES.find(([k]) => k === shelf);
  const found = useFetch(open ? `/products?${s[2]}&limit=60` : null);
  // Pooja shelves hide ready baskets / bouquets; event shelves (wedding, decoration, bouquets…) show everything
  const items = (found.data?.products || []).filter((p) => !POOJA_SHELVES.includes(shelf) || !/basket|tray|bouquet/i.test(p.slug));
  return (
    <div className="pooja-shelf">
      <button type="button" className="shelf-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <strong>{heading || tx('add_pooja')}</strong> <span className="muted small">{tx(open ? 'hide' : 'show')}</span>
      </button>
      {open && (
        <>
          <div className="shelf-tabs" role="tablist" aria-label="Pooja items">
            {shelves.map((k) => SHELVES.find(([x]) => x === k)).filter(Boolean).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={shelf === k} className={`chip chip-sm ${shelf === k ? 'chip-on' : ''}`} onClick={() => setShelf(k)}>{tx(label)}</button>
            ))}
          </div>
          {found.loading && !found.data ? <Spinner /> : (
            <ul className="shelf-grid">
              {items.map((p) => {
                const added = inList.has(p.id);
                return (
                  <li key={p.id}>
                    <button type="button" className={`shelf-tile ${added ? 'added' : ''}`} disabled={added} onClick={() => onAdd(toLine(p))}
                      aria-label={added ? `${nameOf(p)} is in your list` : `Add ${nameOf(p)}`}>
                      <ProductImage src={p.images?.[0]?.url || p.image_url} alt="" className="shelf-img" />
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

/** Search the shop's flowers and fruits and add one to the list */
function AddProduct({ onAdd }) {
  const { nameOf } = useApp();
  const tx = useTx();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const found = useFetch(term.length >= 2 ? `/products?q=${encodeURIComponent(term)}&limit=8` : null);
  const items = found.data?.products || [];
  return (
    <div className="add-product">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('search_ph')} aria-label={tx('search_ph')} />
      {term.length >= 2 && (
        <ul className="add-results">
          {found.loading ? <li className="muted small">{tx('searching')}</li> : !items.length ? <li className="muted small">{tx('nothing_found')}</li> : items.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => { onAdd(toLine(p)); setQ(''); }}>
                + {nameOf(p)} <small className="muted">{tx(p.department === 'fruits' ? 'fruit' : 'flower')}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Saved address or a new one, with pincode buttons and the phone's GPS location */
function AddressFields({ address, setAddress }) {
  const { customer } = useApp();
  const tx = useTx();
  const saved = useFetch(customer ? '/me/addresses' : null, [customer?.id]);
  const areas = useFetch('/delivery/areas');
  const [pick, setPick] = useState('new');
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState(null);
  useEffect(() => {
    if (saved.data?.length && pick === 'new' && !address.line1) choose(String(saved.data[0].id));
  }, [saved.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (id) => {
    setPick(id);
    if (id === 'new') setAddress((a) => ({ ...EMPTY_ADDRESS, contact_name: a.contact_name, contact_phone: a.contact_phone }));
    else setAddress({ ...EMPTY_ADDRESS, ...saved.data.find((a) => String(a.id) === id) });
  };
  const setA = (k) => (e) => setAddress((a) => ({ ...a, [k]: k === 'pincode' || k === 'contact_phone' ? e.target.value.replace(/\D/g, '') : e.target.value }));
  const locate = () => {
    setLocError(null);
    if (!navigator.geolocation) return setLocError(tx('loc_none'));
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); setAddress((a) => ({ ...a, latitude: Number(pos.coords.latitude.toFixed(6)), longitude: Number(pos.coords.longitude.toFixed(6)), location_accuracy_m: Math.round(pos.coords.accuracy || 0) })); },
      (err) => { setLocating(false); setLocError(tx(err.code === 1 ? 'loc_blocked' : 'loc_failed')); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };
  const pinOk = /^\d{6}$/.test(address.pincode);
  const hasPin = address.latitude != null && address.latitude !== '';
  return (
    <>
      {saved.data?.length > 0 && (
        <div className="addr-choices">
          {saved.data.map((a) => (
            <label key={a.id} className={`addr-choice ${pick === String(a.id) ? 'on' : ''}`}>
              <input type="radio" name="pooja-addr" checked={pick === String(a.id)} onChange={() => choose(String(a.id))} />
              <span><strong>{a.label || tx('saved')}</strong> · {a.contact_name}<br /><small className="muted">{a.line1}, {a.city} {a.pincode}</small></span>
            </label>
          ))}
          <label className={`addr-choice ${pick === 'new' ? 'on' : ''}`}><input type="radio" name="pooja-addr" checked={pick === 'new'} onChange={() => choose('new')} /> <span>{tx('new_address')}</span></label>
        </div>
      )}
      {pick === 'new' && (
        <div className="form-grid">
          <label className="field"><span>{tx('a_name')}</span><input value={address.contact_name} onChange={setA('contact_name')} autoComplete="name" /></label>
          <label className="field"><span>{tx('a_mobile')}</span><input inputMode="numeric" maxLength={10} value={address.contact_phone} onChange={setA('contact_phone')} autoComplete="tel-national" /></label>
          <label className="field span-2"><span>{tx('a_line1')}</span><input value={address.line1} onChange={setA('line1')} autoComplete="street-address" /></label>
          <label className="field"><span>{tx('a_landmark')}</span><input value={address.landmark || ''} onChange={setA('landmark')} placeholder={tx('a_landmark_ph')} /></label>
          <label className="field"><span>{tx('a_city')}</span><input value={address.city} onChange={setA('city')} /></label>
          <label className="field"><span>{tx('a_pincode')}</span>
            <input inputMode="numeric" maxLength={6} value={address.pincode} onChange={setA('pincode')} autoComplete="postal-code" className={address.pincode && !pinOk ? 'invalid' : ''} />
            {address.pincode && !pinOk && <small className="error-text">{tx('a_pin_bad')}</small>}
          </label>
          {areas.data?.length > 0 && (
            <div className="pin-chips span-2">
              <span className="small muted">{tx('a_we_deliver')}</span>
              {areas.data.flatMap((ar) => ar.pincodes.map((pc) => (
                <button type="button" key={ar.id + pc} className={`pin-chip ${address.pincode === pc ? 'on' : ''}`} onClick={() => setAddress((a) => ({ ...a, pincode: pc }))}>{ar.name} <strong>{pc}</strong></button>
              )))}
            </div>
          )}
        </div>
      )}
      <div className={`location-box ${hasPin ? 'on' : ''}`}>
        {hasPin
          ? <p className="ok-text"><strong>{tx('loc_added')}</strong> <button type="button" className="link-btn" onClick={() => setAddress((a) => ({ ...a, latitude: null, longitude: null, location_accuracy_m: null }))}>{tx('remove')}</button></p>
          : <button type="button" className="btn btn-outline location-btn" onClick={locate} disabled={locating}>{tx(locating ? 'locating' : 'use_loc')}</button>}
        {locError && <p className="error-text small" role="alert">{locError}</p>}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// The price talk
// ---------------------------------------------------------------------------
export function PriceRequestPage() {
  const { id } = useParams();
  const { customer, authReady, config, notify } = useApp();
  const tx = useTx();
  const req = useFetch(customer ? `/me/price-requests/${id}` : null, [customer?.id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [offer, setOffer] = useState('');
  const [message, setMessage] = useState('');
  const [bargaining, setBargaining] = useState(false);
  const [newSlot, setNewSlot] = useState(null); // when the chosen time got full: { date, slots }

  // Live: check for the shop's answer every 10 seconds while the talk is open
  const open = req.data && ['new', 'quoted', 'countered'].includes(req.data.status);
  useEffect(() => {
    if (!open) return undefined;
    const t = setInterval(() => { if (document.visibilityState === 'visible') req.reload(); }, 10000);
    return () => clearInterval(t);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (authReady && !customer) return <Navigate to={`/login?next=/price-requests/${id}`} replace />;
  if (req.error) return <div className="container page"><ErrorBox message={req.error} onRetry={req.reload} /></div>;
  if (!req.data) return <div className="container page"><Spinner /></div>;
  const r = req.data;
  const lastShop = [...r.offers].reverse().find((o) => o.side === 'shop');
  const [tone, labelKey] = STATUS[r.status];
  const label = tx(labelKey);

  const act = async (path, body, okMsg) => {
    setError(null);
    setBusy(true);
    try {
      const data = await api(`/me/price-requests/${r.id}/${path}`, { method: 'POST', body: body || {} });
      req.setData(data);
      setBargaining(false);
      setOffer('');
      setMessage('');
      setNewSlot(null);
      if (okMsg) notify(okMsg);
    } catch (e) {
      if (e.details?.code === 'slot_unavailable') {
        const d = String(r.pooja_date).slice(0, 10);
        const o = await api(`/delivery/options?pincode=${r.address.pincode}&date=${d}`).catch(() => null);
        setNewSlot({ date: d, slots: o?.slots || [] });
      }
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const accept = (slotId) => act('accept', slotId ? { date: newSlot.date, slot_id: slotId } : {}, tx('t_order'));
  const offerNum = Number(offer);
  const offerOk = offerNum >= Number(r.min_counter) && offerNum < Number(r.current_amount);

  return (
    <div className="container page talk-page">
      <nav className="crumbs" aria-label="Breadcrumb"><Link to="/orders">{tx('my_orders')}</Link> › <span>{r.request_number}</span></nav>
      <div className="talk-head card pad">
        <div>
          <h1 className="h2">{r.icon || '🪔'} {r.title}</h1>
          <p className="muted small">{r.request_number} · {fmtDate(r.pooja_date)} · {r.slot_label}<br />{r.address.line1}, {r.address.area_name || r.address.city} {r.address.pincode}</p>
        </div>
        <span className={`talk-status ${tone}`}>{label}</span>
      </div>

      {/* What you asked for */}
      <details className="card pad talk-list">
        <summary><strong>{tx('your_list')}</strong> · {tx('n_items', r.items.length + r.extras.length)}</summary>
        <ul>
          {r.items.map((i) => <li key={i.product_id}>{i.name} × {qtyText(i.quantity, i.unit)}</li>)}
          {r.extras.map((x, k) => <li key={`x${k}`}>{x.name}{x.quantity ? ` × ${x.quantity}` : ''}</li>)}
        </ul>
        {r.customer_note && <p className="small muted">📝 {r.customer_note}</p>}
      </details>

      {/* The conversation */}
      <section className="talk">
        <div className="bubble shop"><span>{tx('shop')}</span>{tx('got_list')}</div>
        {r.offers.map((o) => (
          <div key={o.id} className={`bubble ${o.side} ${o.is_final ? 'final' : ''}`}>
            <span>{tx(o.side === 'shop' ? 'shop' : 'you')} · {fmtDateTime(o.created_at)}</span>
            <strong className="bubble-amount">{inr(o.amount)}</strong>
            {o.is_final && o.side === 'shop' && <em className="final-tag">{tx('final_price')}</em>}
            {o.message && <p>{o.message}</p>}
          </div>
        ))}
      </section>

      {lastShop && (
        <details className="card pad talk-lines">
          <summary>{tx('see_item_prices')}</summary>
          <table className="lines-table">
            <tbody>
              {lastShop.lines.map((l, k) => <tr key={k}><td>{l.name}</td><td>{l.unit === 'kg' ? qtyText(l.quantity, 'kg') : `× ${Number(l.quantity)}`}</td><td className="num">{inr(Math.round(l.quantity * l.unit_price * 100) / 100)}</td></tr>)}
              {Number(lastShop.extra_charge) > 0 && <tr><td colSpan={2}>{tx('deco_delivery')}</td><td className="num">{inr(lastShop.extra_charge)}</td></tr>}
              {Number(lastShop.discount) > 0 && <tr className="ok-text"><td colSpan={2}>{tx('discount')}</td><td className="num">− {inr(lastShop.discount)}</td></tr>}
              <tr className="total"><td colSpan={2}>{tx('price')}</td><td className="num">{inr(lastShop.amount)}</td></tr>
            </tbody>
          </table>
        </details>
      )}

      {/* What you can do now */}
      <section className="card pad talk-actions">
        {r.status === 'new' && <p className="wait-note">{tx('wait_new')}</p>}
        {r.status === 'countered' && <p className="wait-note">{tx('wait_counter', inr(r.customer_amount))}</p>}

        {r.status === 'quoted' && (
          <>
            <div className="price-now">
              <span>{tx(r.is_final ? 'final_price' : 'shop_price')}</span>
              <strong>{inr(r.current_amount)}</strong>
              {r.expires_at && <small className="muted">{tx('valid_until', fmtDateTime(r.expires_at))}</small>}
            </div>
            <button className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={() => accept()}>{tx('accept_btn', inr(r.current_amount))}</button>
            <p className="muted small center">{tx('cod_on', fmtDate(r.pooja_date), r.slot_label)}</p>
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
                    <button className="btn btn-primary" disabled={busy || !offerOk} onClick={() => act('counter', { amount: offerNum, message: message.trim() || undefined }, tx('t_price_sent'))}>{tx('send_amt', offerNum ? inr(offerNum) : '')}</button>
                    <button className="btn btn-ghost" onClick={() => setBargaining(false)}>{tx('back')}</button>
                  </div>
                  {offer && !offerOk && <p className="error-text small">{tx('enter_between', inr(r.min_counter), inr(Number(r.current_amount) - 1))}</p>}
                </div>
              )
            ) : !r.is_final ? null : <p className="small muted center">{tx('no_more')}</p>}
          </>
        )}

        {newSlot && (
          <div className="alert alert-warn">
            <p>{tx('slot_full', fmtDate(newSlot.date))}</p>
            <div className="slot-list">
              {newSlot.slots.map((s) => <button key={s.id} type="button" className="slot" disabled={!s.available || busy} onClick={() => accept(s.id)}><strong>{s.label}</strong><small>{s.available ? tx('choose') : s.reason}</small></button>)}
            </div>
          </div>
        )}

        {r.status === 'accepted' && (
          <div className="done-box">
            <p className="ok-text"><strong>{tx('agreed', inr(r.current_amount))}</strong></p>
            <p>{tx('placed_for', r.order_number, fmtDate(r.pooja_date), r.slot_label)}</p>
            <Link to={`/orders/${r.order_id}`} className="btn btn-primary">{tx('track')}</Link>
          </div>
        )}
        {['cancelled', 'declined', 'expired'].includes(r.status) && (
          <div className="done-box">
            <p><strong>{label}</strong>{r.close_reason ? ` — ${r.close_reason}` : ''}</p>
            <Link to={r.template_id ? '/flowers/god-seasonal-flowers' : '/event-planner'} className="btn btn-primary">{tx('send_new')}</Link>
          </div>
        )}
        {error && <ErrorBox message={error} />}
        {open && (
          <button className="btn btn-danger-ghost btn-sm cancel-link" disabled={busy} onClick={() => window.confirm(tx('cancel_confirm')) && act('cancel', { reason: 'Cancelled by customer' }, tx('t_cancelled'))}>
            {tx('cancel_req')}
          </button>
        )}
      </section>
    </div>
  );
}

/** "Price requests" list on My orders */
export function PriceRequestList() {
  const { customer } = useApp();
  const tx = useTx();
  const list = useFetch(customer ? '/me/price-requests' : null, [customer?.id]);
  const items = useMemo(() => list.data || [], [list.data]);
  if (!items.length) return null;
  return (
    <section className="price-req-list">
      <h2 className="h3">{tx('price_requests')}</h2>
      <div className="stack">
        {items.map((r) => {
          const [tone, labelKey] = STATUS[r.status];
          const label = tx(labelKey);
          return (
            <Link key={r.id} to={`/price-requests/${r.id}`} className="card order-row-main pr-row">
              <div className="order-row-top"><strong>{r.icon || '🪔'} {r.title}</strong><span className={`talk-status ${tone}`}>{label}</span></div>
              <p className="muted small">{r.request_number} · {fmtDate(r.pooja_date)} · {r.slot_label}
                {r.current_amount ? <> · <strong>{r.is_final ? '🔒 ' : ''}{inr(r.current_amount)}</strong></> : null}
                {r.order_number ? <> · {tx('order_no', r.order_number)}</> : null}</p>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
