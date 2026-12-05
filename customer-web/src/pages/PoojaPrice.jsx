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
const EVENT_EXTRAS = ['Mandap decoration', 'Stage backdrop', 'Entrance toran', 'Car decoration', 'Bridal hair flowers (jada)', 'Welcome garlands', 'Fruit trays', 'Padi (steps) decoration'];
const EMPTY_ADDRESS = { contact_name: '', contact_phone: '', line1: '', line2: '', landmark: '', city: 'Siddipet', pincode: '', latitude: null, longitude: null, location_accuracy_m: null };
const STATUS = {
  new: ['wait', 'Waiting for the shop’s price'],
  quoted: ['you', 'Shop sent a price'],
  countered: ['wait', 'Waiting for the shop to answer'],
  accepted: ['done', 'Order placed'],
  cancelled: ['off', 'Cancelled'],
  declined: ['off', 'Shop declined'],
  expired: ['off', 'Expired'],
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
      te: ['షాప్ ధర పంపుతుంది', 'సాధారణంగా కొన్ని గంటల్లో. ప్రతి వస్తువు ధర "My orders"లో కనిపిస్తుంది. ఆ ధర 48 గంటలు ఉంటుంది.'],
    },
    {
      en: ['Bargain if you like — 2 times', 'Tap “Offer my price” and type your price. Lowest you can offer is 70 % of the shop’s price — e.g. shop price ₹10,000 → you can offer ₹7,000 or more.'],
      te: ['కావాలంటే బేరం చేయండి — 2 సార్లు', '“Offer my price” నొక్కి మీ ధర టైప్ చేయండి. షాప్ ధరలో 70 % కంటే తక్కువ చెప్పలేరు — ఉదా: షాప్ ధర ₹10,000 అయితే ₹7,000 లేదా ఎక్కువ చెప్పవచ్చు.'],
    },
    {
      en: ['The shop answers', 'The shop agrees to your price or sends a new one. 🔒 “Final price” means no more bargaining — only accept or cancel.'],
      te: ['షాప్ జవాబు ఇస్తుంది', 'షాప్ మీ ధరకు ఒప్పుకుంటుంది, లేదా కొత్త ధర పంపుతుంది. 🔒 “Final price” అంటే ఇక బేరం ఉండదు — ఒప్పుకోవచ్చు లేదా క్యాన్సిల్ చేయవచ్చు.'],
    },
    {
      en: ['Accept → your order is placed', 'Tap “Accept” and the order is booked at that price. Pay cash on delivery. Don’t like the price? Cancel — nothing is booked, nothing to pay.'],
      te: ['ఒప్పుకోండి → ఆర్డర్ అవుతుంది', '“Accept” నొక్కితే ఆ ధరకు ఆర్డర్ బుక్ అవుతుంది. డెలివరీ సమయంలో క్యాష్ కట్టండి. ధర నచ్చలేదా? క్యాన్సిల్ చేయండి — ఏమీ బుక్ అవ్వదు, ఏమీ కట్టనవసరం లేదు.'],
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
              <small>{l.products.length} items ready · change anything</small>
            </span>
            <span className="pooja-go">Get your price →</span>
          </Link>
        ))}
        {withCustom && (
          <Link to="/pooja/custom" className="pooja-card pooja-card-custom">
            <span className="pooja-icon" aria-hidden="true">📝</span>
            <span className="pooja-text">
              <strong>Wedding, function or other pooja</strong>
              <small>Make your own list — flowers, fruits, decoration</small>
            </span>
            <span className="pooja-go">Make a list →</span>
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
  const navigate = useNavigate();
  const lists = useFetch('/pooja-lists');
  const tpl = custom ? null : (lists.data || []).find((l) => l.slug === slug);
  const notice = tpl?.min_notice_hours ?? 24;

  const [lines, setLines] = useState(null); // [{product, quantity}]
  const [extras, setExtras] = useState([]);
  const [written, setWritten] = useState(''); // the customer's own list, one item per line
  const [eventType, setEventType] = useState(EVENT_TYPES[0]);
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
  if (!customer) missing.push('sign in');
  if (!chosen.length && !allExtras.length) missing.push('at least one item');
  if (allExtras.length > 40) missing.push('a shorter written list (40 lines at most)');
  if (custom && eventType === 'Other pooja or event' && title.trim().length < 3) missing.push('name of the pooja / event');
  if (!address.line1 || !pincodeOk) missing.push('address with 6-digit pincode');
  if (!/^[6-9]\d{9}$/.test(String(address.contact_phone).replace(/^\+?91/, ''))) missing.push('contact mobile');
  if (!slotId) missing.push('date and time');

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
      notify('Sent! The shop will send you a price.');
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
        {custom ? <Link to="/event-planner">Events &amp; bulk</Link> : <Link to="/flowers/god-seasonal-flowers">God's Seasonal Flowers</Link>} › <span>{custom ? 'Your list' : nameOf(tpl)}</span>
      </nav>
      <div className="page-head">
        <h1>{custom ? <Bi text={{ en: '📝 Your pooja / event list', te: '📝 మీ పూజ / వేడుక లిస్ట్' }} /> : `${tpl.icon} ${nameOf(tpl)}`}</h1>
        {custom
          ? <Bi as="p" className="muted" text={{ en: 'Add flowers, fruits and decoration. The shop sends a price — you can bargain before you order.', te: 'పూలు, పండ్లు, డెకరేషన్ జోడించండి. షాప్ ధర పంపుతుంది — ఆర్డర్ చేసే ముందు మీరు బేరం చేయవచ్చు.' }} />
          : <p className="muted">{tpl.description}</p>}
      </div>
      <BargainGuide />

      {!authReady ? <Spinner /> : !customer && (
        <section className="card pad"><h2 className="h3">Sign in to send your list</h2><SignInForm compact /></section>
      )}

      <section className="card pad">
        <h2 className="h3"><span className="num-badge">1</span> Your list</h2>
        {custom && (
          <div className="form-grid">
            <label className="field"><span>What is it for?</span>
              <select value={eventType} onChange={(e) => setEventType(e.target.value)}>{EVENT_TYPES.map((x) => <option key={x}>{x}</option>)}</select>
            </label>
            {eventType === 'Other pooja or event' && <label className="field"><span>Name of the pooja / event *</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Bhavani deeksha pooja" /></label>}
          </div>
        )}
        {lines.length > 0 && <p className="muted small">Change the amounts with − / +. Set an item to 0 to leave it out.</p>}
        <ul className="pooja-list">
          {lines.map((l, i) => (
            <li key={l.product.product_id} className={l.quantity > 0 ? '' : 'off'}>
              <ProductImage src={l.product.image_url} alt="" className="pooja-thumb" />
              <span className="pooja-name">{nameOf(l.product)}<small>{l.product.department === 'fruits' ? 'Fruit' : 'Flower'}{l.product.unit_label ? ` · ${l.product.unit_label}` : ''}</small></span>
              <Stepper line={l} onChange={(q) => setLines((ls) => ls.map((x, k) => (k === i ? { ...x, quantity: q } : x)))} />
            </li>
          ))}
        </ul>
        <PoojaShelf inList={inList} onAdd={addLine} />
        <AddProduct onAdd={addLine} />

        <h3 className="h4 extras-title">✍️ Or write your own list <span className="muted small">(one item per line — the shop reads it and adds the price)</span></h3>
        <textarea className="write-list" rows={5} maxLength={3000} value={written} onChange={(e) => setWritten(e.target.value)}
          aria-label="Write your own list" placeholder={'e.g.\nBanti poolu 2 kg\nMalle poolu 10 mura\nTamalapaku 50\nKobbari kayalu 11\nAratipandlu 2 dozen'} />
        {writtenItems.length > 0 && <p className="muted small">{writtenItems.length} item{writtenItems.length > 1 ? 's' : ''} written</p>}

        <h3 className="h4 extras-title">Anything else? <span className="muted small">(decoration, coconuts, camphor …)</span></h3>
        {custom && (
          <div className="chip-row">
            {EVENT_EXTRAS.map((x) => (
              <button key={x} type="button" className="chip chip-sm" disabled={extras.some((e) => e.name === x)} onClick={() => setExtras((es) => [...es, { name: x, quantity: '' }])}>+ {x}</button>
            ))}
          </div>
        )}
        {extras.map((x, i) => (
          <div key={i} className="extra-row">
            <input aria-label="Item" value={x.name} maxLength={80} placeholder="Item, e.g. Ghee coconut" onChange={(e) => setExtras((es) => es.map((y, k) => (k === i ? { ...y, name: e.target.value } : y)))} />
            <input aria-label="How many" value={x.quantity} maxLength={40} placeholder="How many" onChange={(e) => setExtras((es) => es.map((y, k) => (k === i ? { ...y, quantity: e.target.value } : y)))} />
            <button type="button" className="icon-btn" aria-label="Remove" onClick={() => setExtras((es) => es.filter((_, k) => k !== i))}>✕</button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExtras((es) => [...es, { name: '', quantity: '' }])}>+ Add another item</button>
        <label className="field note-field"><span>Note for the shop</span>
          <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={custom ? 'Number of guests, colours, decoration ideas…' : 'e.g. 18 steps, 6 swamis, padi decoration at 6 PM'} />
        </label>
      </section>

      <fieldset className="checkout-steps" disabled={!customer}>
        <section className="card pad">
          <h2 className="h3"><span className="num-badge">2</span> Where</h2>
          <AddressFields address={address} setAddress={setAddress} />
        </section>

        <section className="card pad">
          <h2 className="h3"><span className="num-badge">3</span> Pooja date &amp; time</h2>
          <p className="notice-note">⏰ Pooja orders are delivered <strong>from tomorrow onwards</strong>{notice > 0 ? ` — the shop needs at least ${notice} hours to prepare` : ''}.</p>
          {!pincodeOk ? <p className="muted">Enter your pincode above to see dates.</p> : (
            <>
              <div className="date-chips" role="radiogroup" aria-label="Pooja date">
                {poojaDays.slice(0, 21).map((d) => (
                  <button key={d.date} type="button" role="radio" aria-checked={date === d.date} className={`chip ${date === d.date ? 'chip-on' : ''}`}
                    disabled={d.closed || d.available === false} onClick={() => { setDate(d.date); setSlotId(null); }}>
                    {dayLabel(d.date, config.today)}{d.closed ? ' · closed' : d.available === false ? ' · too soon' : ''}
                  </button>
                ))}
              </div>
              {options.loading ? <Spinner label="Checking times…" /> : options.data?.area ? (
                <div className="slot-list" role="radiogroup" aria-label="Time">
                  {options.data.slots.map((s) => (
                    <button key={s.id} type="button" role="radio" aria-checked={slotId === s.id} disabled={!s.available} className={`slot ${slotId === s.id ? 'on' : ''}`} onClick={() => setSlotId(s.id)}>
                      <strong>{s.label}</strong><small>{s.available ? 'Available' : s.reason}</small>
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
          {busy ? 'Sending…' : '📨 Send my list — get the price'}
        </button>
        {missing.length > 0 ? <p className="todo-note">⚠ Still needed: <strong>{missing.join(', ')}</strong></p>
          : <p className="muted small center">No payment now. You only order if you accept the price.</p>}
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
  ['loose', '🌸 Loose flowers', 'category=loose-flowers'],
  ['garlands', '🌼 Garlands', 'category=garlands'],
  ['temple', '🛕 Temple flowers', 'category=temple-offerings'],
  ['leaves', '🌿 Leaves', 'category=pooja-leaves'],
  ['fruits', '🍎 Fruits', 'department=fruits'],
];

/** Tap-to-add tiles of the shop's pooja flowers, garlands, leaves and fruits */
function PoojaShelf({ inList, onAdd }) {
  const { nameOf } = useApp();
  const [shelf, setShelf] = useState('loose');
  const [open, setOpen] = useState(true);
  const s = SHELVES.find(([k]) => k === shelf);
  const found = useFetch(open ? `/products?${s[2]}&limit=60` : null);
  const items = (found.data?.products || []).filter((p) => !/basket|tray|bouquet/i.test(p.slug));
  return (
    <div className="pooja-shelf">
      <button type="button" className="shelf-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <strong>➕ Add pooja flowers &amp; fruits</strong> <span className="muted small">{open ? 'Hide ▲' : 'Show ▼'}</span>
      </button>
      {open && (
        <>
          <div className="shelf-tabs" role="tablist" aria-label="Pooja items">
            {SHELVES.map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={shelf === k} className={`chip chip-sm ${shelf === k ? 'chip-on' : ''}`} onClick={() => setShelf(k)}>{label}</button>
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
                      <span className={`shelf-add ${added ? 'on' : ''}`}>{added ? '✓ Added' : '+ Add'}</span>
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
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const found = useFetch(term.length >= 2 ? `/products?q=${encodeURIComponent(term)}&limit=8` : null);
  const items = found.data?.products || [];
  return (
    <div className="add-product">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Add more flowers or fruits — type a name" aria-label="Add more flowers or fruits" />
      {term.length >= 2 && (
        <ul className="add-results">
          {found.loading ? <li className="muted small">Searching…</li> : !items.length ? <li className="muted small">Nothing found — add it under “Anything else?”</li> : items.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => { onAdd(toLine(p)); setQ(''); }}>
                + {nameOf(p)} <small className="muted">{p.department === 'fruits' ? 'Fruit' : 'Flower'}</small>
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
    if (!navigator.geolocation) return setLocError('This phone cannot share location — please type a landmark.');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); setAddress((a) => ({ ...a, latitude: Number(pos.coords.latitude.toFixed(6)), longitude: Number(pos.coords.longitude.toFixed(6)), location_accuracy_m: Math.round(pos.coords.accuracy || 0) })); },
      (err) => { setLocating(false); setLocError(err.code === 1 ? 'Location permission was blocked. Allow it in the browser settings and tap again.' : 'Could not find your location. Turn on GPS and tap again.'); },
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
              <span><strong>{a.label || 'Saved'}</strong> · {a.contact_name}<br /><small className="muted">{a.line1}, {a.city} {a.pincode}</small></span>
            </label>
          ))}
          <label className={`addr-choice ${pick === 'new' ? 'on' : ''}`}><input type="radio" name="pooja-addr" checked={pick === 'new'} onChange={() => choose('new')} /> <span>+ New address</span></label>
        </div>
      )}
      {pick === 'new' && (
        <div className="form-grid">
          <label className="field"><span>Contact name *</span><input value={address.contact_name} onChange={setA('contact_name')} autoComplete="name" /></label>
          <label className="field"><span>Contact mobile *</span><input inputMode="numeric" maxLength={10} value={address.contact_phone} onChange={setA('contact_phone')} autoComplete="tel-national" /></label>
          <label className="field span-2"><span>House no., street, area / temple *</span><input value={address.line1} onChange={setA('line1')} autoComplete="street-address" /></label>
          <label className="field"><span>Landmark</span><input value={address.landmark || ''} onChange={setA('landmark')} placeholder="Near temple, opp. bus stop…" /></label>
          <label className="field"><span>City *</span><input value={address.city} onChange={setA('city')} /></label>
          <label className="field"><span>Pincode *</span>
            <input inputMode="numeric" maxLength={6} value={address.pincode} onChange={setA('pincode')} autoComplete="postal-code" className={address.pincode && !pinOk ? 'invalid' : ''} />
            {address.pincode && !pinOk && <small className="error-text">Pincode must be 6 digits</small>}
          </label>
          {areas.data?.length > 0 && (
            <div className="pin-chips span-2">
              <span className="small muted">We deliver to — tap your area:</span>
              {areas.data.flatMap((ar) => ar.pincodes.map((pc) => (
                <button type="button" key={ar.id + pc} className={`pin-chip ${address.pincode === pc ? 'on' : ''}`} onClick={() => setAddress((a) => ({ ...a, pincode: pc }))}>{ar.name} <strong>{pc}</strong></button>
              )))}
            </div>
          )}
        </div>
      )}
      <div className={`location-box ${hasPin ? 'on' : ''}`}>
        {hasPin
          ? <p className="ok-text"><strong>📍 Exact location added ✓</strong> <button type="button" className="link-btn" onClick={() => setAddress((a) => ({ ...a, latitude: null, longitude: null, location_accuracy_m: null }))}>Remove</button></p>
          : <button type="button" className="btn btn-outline location-btn" onClick={locate} disabled={locating}>{locating ? 'Finding your location…' : '📍 Use my current location (if you are at the pooja place)'}</button>}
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
  const [tone, label] = STATUS[r.status];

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
  const accept = (slotId) => act('accept', slotId ? { date: newSlot.date, slot_id: slotId } : {}, 'Order placed! 🌼');
  const offerNum = Number(offer);
  const offerOk = offerNum >= Number(r.min_counter) && offerNum < Number(r.current_amount);

  return (
    <div className="container page talk-page">
      <nav className="crumbs" aria-label="Breadcrumb"><Link to="/orders">My orders</Link> › <span>{r.request_number}</span></nav>
      <div className="talk-head card pad">
        <div>
          <h1 className="h2">{r.icon || '🪔'} {r.title}</h1>
          <p className="muted small">{r.request_number} · {fmtDate(r.pooja_date)} · {r.slot_label}<br />{r.address.line1}, {r.address.area_name || r.address.city} {r.address.pincode}</p>
        </div>
        <span className={`talk-status ${tone}`}>{label}</span>
      </div>

      {/* What you asked for */}
      <details className="card pad talk-list">
        <summary><strong>Your list</strong> · {r.items.length + r.extras.length} items</summary>
        <ul>
          {r.items.map((i) => <li key={i.product_id}>{i.name} × {qtyText(i.quantity, i.unit)}</li>)}
          {r.extras.map((x, k) => <li key={`x${k}`}>{x.name}{x.quantity ? ` × ${x.quantity}` : ''}</li>)}
        </ul>
        {r.customer_note && <p className="small muted">📝 {r.customer_note}</p>}
      </details>

      {/* The conversation */}
      <section className="talk">
        <div className="bubble shop"><span>🌼 Shop</span>We have your list. We will send a price soon.</div>
        {r.offers.map((o) => (
          <div key={o.id} className={`bubble ${o.side} ${o.is_final ? 'final' : ''}`}>
            <span>{o.side === 'shop' ? '🌼 Shop' : '🙂 You'} · {fmtDateTime(o.created_at)}</span>
            <strong className="bubble-amount">{inr(o.amount)}</strong>
            {o.is_final && o.side === 'shop' && <em className="final-tag">🔒 Final price</em>}
            {o.message && <p>{o.message}</p>}
          </div>
        ))}
      </section>

      {lastShop && (
        <details className="card pad talk-lines">
          <summary>See the shop's item prices</summary>
          <table className="lines-table">
            <tbody>
              {lastShop.lines.map((l, k) => <tr key={k}><td>{l.name}</td><td>{l.unit === 'kg' ? qtyText(l.quantity, 'kg') : `× ${Number(l.quantity)}`}</td><td className="num">{inr(Math.round(l.quantity * l.unit_price * 100) / 100)}</td></tr>)}
              {Number(lastShop.extra_charge) > 0 && <tr><td colSpan={2}>Decoration / delivery</td><td className="num">{inr(lastShop.extra_charge)}</td></tr>}
              {Number(lastShop.discount) > 0 && <tr className="ok-text"><td colSpan={2}>Discount</td><td className="num">− {inr(lastShop.discount)}</td></tr>}
              <tr className="total"><td colSpan={2}>Price</td><td className="num">{inr(lastShop.amount)}</td></tr>
            </tbody>
          </table>
        </details>
      )}

      {/* What you can do now */}
      <section className="card pad talk-actions">
        {r.status === 'new' && <p className="wait-note">⏳ The shop is checking your list. You will see the price here — this page updates by itself.</p>}
        {r.status === 'countered' && <p className="wait-note">⏳ You offered <strong>{inr(r.customer_amount)}</strong>. Waiting for the shop to answer…</p>}

        {r.status === 'quoted' && (
          <>
            <div className="price-now">
              <span>{r.is_final ? '🔒 Final price' : 'Shop’s price'}</span>
              <strong>{inr(r.current_amount)}</strong>
              {r.expires_at && <small className="muted">Valid until {fmtDateTime(r.expires_at)}</small>}
            </div>
            <button className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={() => accept()}>✅ Accept {inr(r.current_amount)} &amp; place order</button>
            <p className="muted small center">Cash on delivery · {fmtDate(r.pooja_date)}, {r.slot_label}</p>
            {r.can_counter ? (
              !bargaining ? (
                <button className="btn btn-outline btn-block" disabled={busy} onClick={() => setBargaining(true)}>💬 Offer my price ({r.counters_left} {r.counters_left === 1 ? 'chance' : 'chances'} left)</button>
              ) : (
                <div className="counter-box">
                  <label className="field"><span>Your price (₹)</span>
                    <input inputMode="numeric" value={offer} onChange={(e) => setOffer(e.target.value.replace(/[^\d]/g, ''))} placeholder={`${Number(r.min_counter)} – ${Number(r.current_amount) - 1}`} autoFocus />
                  </label>
                  <p className="small muted">Lowest you can offer: <strong>{inr(r.min_counter)}</strong> (70 % of the shop's price). {r.counters_left === 1 ? 'This is your last offer — after it the shop sends a final price.' : ''}</p>
                  <label className="field"><span>Message (optional)</span><input value={message} maxLength={300} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. Regular customer, please reduce" /></label>
                  <div className="row-gap">
                    <button className="btn btn-primary" disabled={busy || !offerOk} onClick={() => act('counter', { amount: offerNum, message: message.trim() || undefined }, 'Your price was sent')}>Send {offerNum ? inr(offerNum) : 'my price'}</button>
                    <button className="btn btn-ghost" onClick={() => setBargaining(false)}>Back</button>
                  </div>
                  {offer && !offerOk && <p className="error-text small">Enter between {inr(r.min_counter)} and {inr(Number(r.current_amount) - 1)}</p>}
                </div>
              )
            ) : !r.is_final ? null : <p className="small muted center">This is the final price — no more bargaining.</p>}
          </>
        )}

        {newSlot && (
          <div className="alert alert-warn">
            <p>That time is full now. Choose another time on {fmtDate(newSlot.date)}:</p>
            <div className="slot-list">
              {newSlot.slots.map((s) => <button key={s.id} type="button" className="slot" disabled={!s.available || busy} onClick={() => accept(s.id)}><strong>{s.label}</strong><small>{s.available ? 'Choose' : s.reason}</small></button>)}
            </div>
          </div>
        )}

        {r.status === 'accepted' && (
          <div className="done-box">
            <p className="ok-text"><strong>✅ Price agreed: {inr(r.current_amount)}</strong></p>
            <p>Your order <strong>{r.order_number}</strong> is placed for {fmtDate(r.pooja_date)}, {r.slot_label}. Pay cash on delivery.</p>
            <Link to={`/orders/${r.order_id}`} className="btn btn-primary">Track my order →</Link>
          </div>
        )}
        {['cancelled', 'declined', 'expired'].includes(r.status) && (
          <div className="done-box">
            <p><strong>{label}</strong>{r.close_reason ? ` — ${r.close_reason}` : ''}</p>
            <Link to={r.template_id ? '/flowers/god-seasonal-flowers' : '/event-planner'} className="btn btn-primary">Send a new list</Link>
          </div>
        )}
        {error && <ErrorBox message={error} />}
        {open && (
          <button className="btn btn-danger-ghost btn-sm cancel-link" disabled={busy} onClick={() => window.confirm('Cancel this price request? No order will be placed.') && act('cancel', { reason: 'Cancelled by customer' }, 'Request cancelled')}>
            Cancel request
          </button>
        )}
      </section>
    </div>
  );
}

/** "Price requests" list on My orders */
export function PriceRequestList() {
  const { customer } = useApp();
  const list = useFetch(customer ? '/me/price-requests' : null, [customer?.id]);
  const items = useMemo(() => list.data || [], [list.data]);
  if (!items.length) return null;
  return (
    <section className="price-req-list">
      <h2 className="h3">🪔 Price requests</h2>
      <div className="stack">
        {items.map((r) => {
          const [tone, label] = STATUS[r.status];
          return (
            <Link key={r.id} to={`/price-requests/${r.id}`} className="card order-row-main pr-row">
              <div className="order-row-top"><strong>{r.icon || '🪔'} {r.title}</strong><span className={`talk-status ${tone}`}>{label}</span></div>
              <p className="muted small">{r.request_number} · {fmtDate(r.pooja_date)} · {r.slot_label}
                {r.current_amount ? <> · <strong>{r.is_final ? '🔒 ' : ''}{inr(r.current_amount)}</strong></> : null}
                {r.order_number ? <> · order {r.order_number}</> : null}</p>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
