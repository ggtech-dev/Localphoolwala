// Pooja tab: everything for the pooja from the pooja stores near the customer — kumkum, camphor, oil, lamps,
// idols, books and ready vratham kits — in the same look as the Fruits tab. Three inner tabs:
//   Items  — every pooja item ONCE (one photo), with the lowest price nearby; tap → compare the stores and pick one
//   Kits   — ready vratham / pooja kits as big cards with what is inside the box
//   Stores — the pooja stores near the customer; tap → that store's own list
// Items go in the same cart as flowers and fruits: one rider collects from every shop and brings it all together.
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useData } from '@phoolwala/shared/hooks.js';
import { api } from '../api.js';
import { useStore, locQuery } from '../store.jsx';
import { Icon } from '../site/icons.jsx';
import { Spinner, ProductCard, ProductImage, inr } from '../site/components.jsx';

const TX = {
  en: {
    title: 'Pooja Samagri', sub: 'Kumkum, camphor, agarbatti, oil, lamps, idols and ready vratham kits from pooja stores near you.',
    combo: 'Order with your flowers and fruits: one rider collects from every shop and brings it together, with one delivery charge.',
    tab_items: 'All items', tab_kits: 'Ready kits', tab_stores: 'Pooja stores',
    find: 'Search pooja items', avail: 'Available near me', all: 'All',
    kits_sub: 'Everything for the pooja in one box. Add flowers and fruits in the same order.',
    includes: 'In the box', from: 'from', stores_n: (n) => `${n} store${n === 1 ? '' : 's'}`, choose: 'Choose store', none_near: 'Not nearby yet',
    stores_sub: (n, o) => `${n} pooja store${n === 1 ? '' : 's'} near you · ${o} open now`, open: 'Open', closed: 'Closed', items: 'items',
    empty: 'No pooja items match', empty_sub: 'Try another word or category.', reset: 'Show all items',
    no_stores: 'No pooja store near you yet. You can still look around the items.',
    away: 'We are not in this area yet. You can still look around the pooja items.',
  },
  te: {
    title: 'పూజ సామాగ్రి', sub: 'కుంకుమ, కర్పూరం, అగరబత్తీలు, నూనె, దీపాలు, విగ్రహాలు, వ్రతం కిట్లు — మీ దగ్గరి పూజ షాపుల నుండి.',
    combo: 'పూలు, పండ్లతో కలిపి ఆర్డర్ చేయండి: ఒకే డెలివరీ బాయ్ అన్ని షాపుల నుండి తెచ్చి ఇస్తారు, ఒకే డెలివరీ ఛార్జ్.',
    tab_items: 'అన్ని వస్తువులు', tab_kits: 'రెడీ కిట్లు', tab_stores: 'పూజ షాపులు',
    find: 'పూజ సామాగ్రి వెతకండి', avail: 'దగ్గరలో దొరికేవి', all: 'అన్నీ',
    kits_sub: 'పూజకు కావలసినవన్నీ ఒకే బాక్స్‌లో. పూలు, పండ్లు అదే ఆర్డర్‌లో కలపండి.',
    includes: 'బాక్స్‌లో ఉన్నవి', from: 'నుండి', stores_n: (n) => `${n} షాపులు`, choose: 'షాపు ఎంచుకోండి', none_near: 'దగ్గరలో ఇంకా లేదు',
    stores_sub: (n, o) => `మీ దగ్గర ${n} పూజ షాపులు · ${o} తెరిచి ఉన్నాయి`, open: 'తెరిచి ఉంది', closed: 'మూసి ఉంది', items: 'వస్తువులు',
    empty: 'పూజ సామాగ్రి దొరకలేదు', empty_sub: 'వేరే పదం లేదా విభాగం ఎంచుకోండి.', reset: 'అన్నీ చూపించు',
    no_stores: 'మీ దగ్గర ఇంకా పూజ షాపు లేదు — వస్తువులు చూడవచ్చు.',
    away: 'మేము ఈ ప్రాంతానికి ఇంకా రాలేదు. పూజ సామాగ్రి చూడవచ్చు.',
  },
};
const TABS = ['items', 'kits', 'stores'];
const KITS_SLUG = 'pooja-kits';

export default function Pooja() {
  const { lang, nameOf, location, setDept } = useStore();
  useEffect(() => setDept('pooja'), [setDept]);
  const tx = TX[lang] || TX.en;
  const [params, setParams] = useSearchParams();
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'items';
  const catalog = useData(() => api.get(`/public/catalog?${locQuery(location)}`), [location?.lat, location?.lng]);
  const shops = useData(() => (location ? api.get(`/public/shops?type=pooja&${locQuery(location)}`) : Promise.resolve(null)), [location?.lat, location?.lng]);
  const c = catalog.data;
  const cats = useMemo(() => (c?.categories || []).filter((x) => x.department === 'pooja' && x.product_ids?.length), [c]);
  const items = useMemo(() => (c?.products || []).filter((p) => p.department === 'pooja'), [c]);
  const kitCat = cats.find((x) => x.slug === KITS_SLUG);
  const kits = useMemo(() => items.filter((p) => kitCat?.product_ids?.includes(p.id)), [items, kitCat]);
  const stores = shops.data?.shops || [];

  return (
    <div className="lp">
      <div className="container page pooja-page">
        <div className="page-head">
          <h1><span className="title-icon title-icon-pooja"><Icon name="temple" size={26} /></span> {tx.title}</h1>
          <p className="muted">{tx.sub}</p>
        </div>
        {c && !c.franchise && <div className="alert alert-warn">📍 {tx.away}</div>}
        <div className="pooja-combo"><span aria-hidden="true">🌸 + 🪔 + 🍎</span><p>{tx.combo}</p></div>

        <div className="pooja-tabs" role="tablist" aria-label={tx.title}>
          {TABS.map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`pooja-tab ${tab === k ? 'is-on' : ''}`}
              onClick={() => setParams(k === 'items' ? {} : { tab: k }, { replace: true })}>
              {tx[`tab_${k}`]}
              {k === 'kits' && kits.length > 0 && <span className="pooja-tab-n">{kits.length}</span>}
              {k === 'stores' && stores.length > 0 && <span className="pooja-tab-n">{stores.length}</span>}
            </button>
          ))}
        </div>

        {!c ? <Spinner /> : catalog.error ? <div className="alert alert-error">{catalog.error.message}</div>
          : tab === 'items' ? <ItemsTab tx={tx} items={items} cats={cats.filter((x) => x.slug !== KITS_SLUG)} nameOf={nameOf} />
          : tab === 'kits' ? <KitsTab tx={tx} kits={kits} nameOf={nameOf} lang={lang} />
          : <StoresTab tx={tx} state={shops} stores={stores} />}
      </div>
    </div>
  );
}

/** Every pooja item once, with the lowest price nearby. Category chips, a search box and "available near me". */
function ItemsTab({ tx, items, cats, nameOf }) {
  const [cat, setCat] = useState(null);
  const [q, setQ] = useState('');
  const [near, setNear] = useState(false);
  const list = useMemo(() => {
    const words = q.trim().toLowerCase();
    return items.filter((p) => (!cat || p.category_ids?.includes(cat))
      && (!near || Number(p.shop_count) > 0)
      && (!words || `${p.name} ${p.name_te || ''}`.toLowerCase().includes(words)));
  }, [items, cat, q, near]);
  const filtered = Boolean(cat || q || near);
  return (
    <>
      <div className="pooja-tools">
        <label className="pooja-search">
          <Icon name="search" size={18} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx.find} aria-label={tx.find} enterKeyHint="search" />
        </label>
        <label className="check"><input type="checkbox" checked={near} onChange={(e) => setNear(e.target.checked)} /> {tx.avail}</label>
      </div>
      <div className="pooja-chips" role="group" aria-label="Categories">
        <button type="button" className={`chip ${!cat ? 'chip-on' : ''}`} aria-pressed={!cat} onClick={() => setCat(null)}>{tx.all}</button>
        {cats.map((x) => (
          <button key={x.id} type="button" className={`chip ${cat === x.id ? 'chip-on' : ''}`} aria-pressed={cat === x.id} onClick={() => setCat(cat === x.id ? null : x.id)}>
            <span aria-hidden="true">{x.icon}</span> {nameOf(x)}
          </button>
        ))}
      </div>
      {list.length ? (
        <div className="grid products-grid">{list.map((p) => <ProductCard key={p.id} p={p} />)}</div>
      ) : (
        <div className="empty">
          <div className="empty-icon" aria-hidden="true">🪔</div>
          <h3>{tx.empty}</h3>
          <p className="muted">{tx.empty_sub}</p>
          {filtered && <button type="button" className="btn btn-primary" onClick={() => { setCat(null); setQ(''); setNear(false); }}>{tx.reset}</button>}
        </div>
      )}
    </>
  );
}

/** Ready kits: big cards that say what is in the box. The description is "Includes: a, b, c". */
function KitsTab({ tx, kits, nameOf, lang }) {
  return (
    <>
      <p className="muted pooja-kits-sub">{tx.kits_sub}</p>
      <div className="kit-grid">
        {kits.map((k) => {
          const inside = (k.description || '').replace(/^Includes:\s*/i, '').split(/,\s*/).filter(Boolean);
          const there = Number(k.shop_count) > 0 && k.min_price != null;
          const alt = lang === 'te' ? k.name : k.name_te;
          return (
            <Link key={k.id} to={`/product/${k.id}`} className={`kit-card ${there ? '' : 'is-unavailable'}`}>
              <div className="kit-img"><ProductImage src={k.image_url} alt={k.name} className="product-img" icon="kalasam" /></div>
              <div className="kit-body">
                <h3>{nameOf(k)}</h3>
                {alt && alt !== nameOf(k) && <p className="kit-alt">{alt}</p>}
                {inside.length > 0 && (
                  <div className="kit-inside">
                    <span className="kit-inside-label">{tx.includes}</span>
                    <ul>{inside.slice(0, 8).map((x) => <li key={x}>{x}</li>)}{inside.length > 8 && <li className="more">+{inside.length - 8}</li>}</ul>
                  </div>
                )}
                <div className="kit-foot">
                  {there ? (
                    <div className="price">
                      <small>{tx.from}</small> <strong>{inr(k.min_price)}</strong>
                      {k.mrp && Number(k.mrp) > Number(k.min_price) && <s className="mrp">{inr(k.mrp)}</s>}
                      <small className="kit-stores">· {tx.stores_n(Number(k.shop_count))}</small>
                    </div>
                  ) : <span className="badge badge-muted">{tx.none_near}</span>}
                  {there && <span className="btn btn-sm btn-primary" aria-hidden="true">{tx.choose}</span>}
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </>
  );
}

/** Pooja stores near the customer, open ones first */
function StoresTab({ tx, state, stores }) {
  if (!state.data) return <Spinner />;
  if (!stores.length) return <div className="alert alert-info">🪔 {tx.no_stores}</div>;
  const open = stores.filter((s) => s.accepting).length;
  return (
    <>
      <p className="muted pooja-kits-sub">{tx.stores_sub(stores.length, open)}</p>
      <div className="pooja-stores">
        {stores.map((s) => (
          <Link key={s.id} to={`/shop/${s.id}`} className={`pooja-store ${s.accepting ? '' : 'is-closed'}`}>
            <span className="pooja-store-pic">{s.photo_url ? <img src={s.photo_url} alt="" loading="lazy" /> : <span aria-hidden="true">🪔</span>}</span>
            <span className="pooja-store-body">
              <strong>{s.shop_name}</strong>
              <small>{s.address_line}{s.landmark ? `, ${s.landmark}` : ''}</small>
              <span className="pooja-store-meta">
                <span className={`dot ${s.accepting ? 'on' : ''}`}>{s.accepting ? tx.open : tx.closed}</span>
                <span><Icon name="pin" size={14} /> {Number(s.distance_km).toFixed(1)} km</span>
                {s.accepting && <span><Icon name="clock" size={14} /> {s.eta_minutes} min</span>}
                <span>{s.item_count} {tx.items}</span>
                {s.rating && <span>★ {s.rating}</span>}
              </span>
            </span>
            <Icon name="chevron" size={18} />
          </Link>
        ))}
      </div>
    </>
  );
}
