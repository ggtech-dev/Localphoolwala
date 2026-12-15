// Fruits tab: same look as the live LocalPhoolwala "Fruits" page (customer-web/src/pages/Browse.jsx → FruitsPage):
// title with the green fruit icon, a filter box (type of fruit, budget, available only, sort) and the product grid.
// Marketplace change: every card shows the LOWEST price among the FRUITS shops near the customer, and the
// fruits shops near the customer are one tap away.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '@phoolwala/shared/hooks.js';
import { api } from '../api.js';
import { useStore, locQuery } from '../store.jsx';
import { Icon } from '../site/icons.jsx';
import { Spinner, ProductCard, CatIcon } from '../site/components.jsx';

const BUDGETS = [
  { label: 'Under ₹100', max: 99 },
  { label: '₹100–₹300', min: 100, max: 300 },
  { label: '₹300–₹1,000', min: 300, max: 1000 },
  { label: 'Above ₹1,000', min: 1000 },
];
const TX = {
  en: { title: 'Fruits', sub: 'Daily and seasonal fruits, pooja fruit packs, gift baskets and trays for functions.', type: 'Type', budget: 'Budget',
        avail: 'Available near me', popular: 'Popular', low: 'Price: low to high', high: 'Price: high to low', name: 'Name',
        shops: (n) => `${n} fruit shop${n === 1 ? '' : 's'} near you`, see: 'See shops', none_shops: 'No fruit shop near you yet — you can still look around.',
        empty: 'No fruits match', empty_sub: 'Try another type or budget.', reset: 'Show all fruits', away: 'We are not in this area yet. You can still look around the fruits.' },
  te: { title: 'పండ్లు', sub: 'రోజువారీ & సీజన్ పండ్లు, పూజ పండ్ల ప్యాక్‌లు, బహుమతి బుట్టలు, శుభకార్యాలకు ట్రేలు.', type: 'రకం', budget: 'బడ్జెట్',
        avail: 'దగ్గరలో దొరికేవి', popular: 'ప్రసిద్ధమైనవి', low: 'ధర: తక్కువ నుండి', high: 'ధర: ఎక్కువ నుండి', name: 'పేరు',
        shops: (n) => `మీ దగ్గర ${n} పండ్ల షాపులు`, see: 'షాపులు చూడండి', none_shops: 'మీ దగ్గర ఇంకా పండ్ల షాపు లేదు — పండ్లు చూడవచ్చు.',
        empty: 'పండ్లు దొరకలేదు', empty_sub: 'వేరే రకం లేదా బడ్జెట్ ఎంచుకోండి.', reset: 'అన్ని పండ్లు చూపించు', away: 'మేము ఈ ప్రాంతానికి ఇంకా రాలేదు. పండ్లు చూడవచ్చు.' },
};

export default function Fruits() {
  const { lang, nameOf, location, setDept, t } = useStore();
  useEffect(() => setDept('fruits'), [setDept]);
  const tx = TX[lang] || TX.en;
  const catalog = useData(() => api.get(`/public/catalog?${locQuery(location)}`), [location?.lat, location?.lng]);
  const shops = useData(() => (location ? api.get(`/public/shops?type=fruits&${locQuery(location)}`) : Promise.resolve(null)), [location?.lat, location?.lng]);
  const [f, setF] = useState({ cat: null, budget: null, availableOnly: false, sort: 'popular' });
  const c = catalog.data;
  const cats = useMemo(() => (c?.categories || []).filter((x) => x.department === 'fruits' && x.product_ids?.length), [c]);
  const fruits = useMemo(() => (c?.products || []).filter((p) => p.department === 'fruits'), [c]);

  const list = useMemo(() => {
    const b = BUDGETS.find((x) => x.label === f.budget);
    const price = (p) => Number(p.min_price ?? p.suggested_price ?? 0);
    const rows = fruits.filter((p) => (!f.cat || p.category_ids?.includes(f.cat))
      && (!f.availableOnly || Number(p.shop_count) > 0)
      && (!b || (Number(p.shop_count) > 0 && (!b.min || price(p) >= b.min) && (!b.max || price(p) <= b.max))));
    const sorters = {
      popular: null,   // the API already puts fruits sold nearby first
      price_asc: (a, z) => price(a) - price(z),
      price_desc: (a, z) => price(z) - price(a),
      name: (a, z) => nameOf(a).localeCompare(nameOf(z)),
    };
    return sorters[f.sort] ? [...rows].sort(sorters[f.sort]) : rows;
  }, [fruits, f, nameOf]);
  const filtered = !!(f.cat || f.budget || f.availableOnly);
  const toggle = (k, v) => setF((s) => ({ ...s, [k]: s[k] === v ? null : v }));
  const nShops = shops.data?.shops?.length || 0;

  return (
    <div className="lp">
      <div className="container page">
        <div className="page-head">
          <h1><span className="title-icon title-icon-fruits"><Icon name="fruit" size={24} /></span> {tx.title}</h1>
          <p className="muted">{tx.sub}</p>
        </div>

        {c && !c.franchise && <div className="alert alert-warn">📍 {tx.away}</div>}
        {c?.franchise && shops.data && (
          nShops > 0 ? (
            <Link to="/shops?type=fruits" className="fruit-shops-link">
              <span className="fruit-shops-icon" aria-hidden="true">🏪</span>
              <span><strong>{tx.shops(nShops)}</strong><small>{shops.data.shops.filter((s) => s.accepting).length} open now</small></span>
              <span className="link link-arrow">{tx.see} <Icon name="chevron" size={16} /></span>
            </Link>
          ) : <div className="alert alert-info">🍎 {tx.none_shops}</div>
        )}

        {cats.length > 0 && (
          <div className="cat-grid fruit-cats">
            {cats.map((cat) => (
              <button key={cat.id} type="button" className={`cat-tile ${f.cat === cat.id ? 'is-on' : ''}`} aria-pressed={f.cat === cat.id} onClick={() => toggle('cat', cat.id)}>
                <span className="cat-tile-icon" aria-hidden="true"><CatIcon c={cat} size={44} /></span>
                <span className="cat-tile-name">{nameOf(cat)}</span>
              </button>
            ))}
          </div>
        )}

        <div className="filters">
          <div className="filter-row" role="group" aria-label={tx.type}>
            <span className="filter-label">{tx.type}</span>
            <button className={`chip ${!f.cat ? 'chip-on' : ''}`} aria-pressed={!f.cat} onClick={() => setF((s) => ({ ...s, cat: null }))}>{t('all')}</button>
            {cats.map((cat) => (
              <button key={cat.id} className={`chip ${f.cat === cat.id ? 'chip-on' : ''}`} aria-pressed={f.cat === cat.id} onClick={() => toggle('cat', cat.id)}>{cat.icon} {nameOf(cat)}</button>
            ))}
          </div>
          <div className="filter-row" role="group" aria-label={tx.budget}>
            <span className="filter-label">{tx.budget}</span>
            {BUDGETS.map((b) => (
              <button key={b.label} className={`chip ${f.budget === b.label ? 'chip-on' : ''}`} aria-pressed={f.budget === b.label} onClick={() => toggle('budget', b.label)}>{b.label}</button>
            ))}
          </div>
          <div className="filter-row">
            <label className="check">
              <input type="checkbox" checked={f.availableOnly} onChange={(e) => setF((s) => ({ ...s, availableOnly: e.target.checked }))} />
              {tx.avail}
            </label>
            <select value={f.sort} onChange={(e) => setF((s) => ({ ...s, sort: e.target.value }))} aria-label="Sort">
              <option value="popular">{tx.popular}</option>
              <option value="price_asc">{tx.low}</option>
              <option value="price_desc">{tx.high}</option>
              <option value="name">{tx.name}</option>
            </select>
          </div>
        </div>

        {!c ? <Spinner /> : catalog.error ? <div className="alert alert-error">{catalog.error.message}</div> : list.length ? (
          <div className="grid products-grid">
            {list.map((p) => <ProductCard key={p.id} p={p} />)}
          </div>
        ) : (
          <div className="empty">
            <div className="empty-icon" aria-hidden="true">🍎</div>
            <h3>{tx.empty}</h3>
            <p className="muted">{tx.empty_sub}</p>
            {filtered && <button className="btn btn-primary" onClick={() => setF({ cat: null, budget: null, availableOnly: false, sort: f.sort })}>{tx.reset}</button>}
          </div>
        )}
      </div>
    </div>
  );
}
