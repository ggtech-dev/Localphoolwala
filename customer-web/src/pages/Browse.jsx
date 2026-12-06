import { useEffect, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useApp } from '../store.jsx';
import { useFetch, ProductGrid, Spinner, ErrorBox, Empty, Steps, CatIcon } from '../components.jsx';
import { Icon } from '../icons.jsx';
import { addDays, dayLabel } from '../format.js';
import { PoojaCards } from './PoojaPrice.jsx';

const BUDGETS = [
  { label: 'Under ₹300', max: 299 },
  { label: '₹300–₹700', min: 300, max: 700 },
  { label: '₹700–₹1,500', min: 700, max: 1500 },
  { label: 'Above ₹1,500', min: 1500 },
];

function Filters({ department, state, setState, today }) {
  const filters = useFetch(`/filters?department=${department}`);
  const toggle = (key, value) => setState((s) => ({ ...s, [key]: s[key] === value ? null : value }));
  return (
    <div className="filters">
      <div className="filter-row" role="group" aria-label="Delivery date">
        <span className="filter-label">For</span>
        {[0, 1, 2].map((n) => {
          const d = addDays(today, n);
          return (
            <button key={d} className={`chip ${state.date === d ? 'chip-on' : ''}`} onClick={() => setState((s) => ({ ...s, date: d }))}>
              {dayLabel(d, today)}
            </button>
          );
        })}
      </div>
      <div className="filter-row" role="group" aria-label="Budget">
        <span className="filter-label">Budget</span>
        {BUDGETS.map((b) => (
          <button key={b.label} className={`chip ${state.budget === b.label ? 'chip-on' : ''}`} onClick={() => toggle('budget', b.label)}>{b.label}</button>
        ))}
      </div>
      {department === 'flowers' && filters.data?.colors?.length > 0 && (
        <div className="filter-row" role="group" aria-label="Colour">
          <span className="filter-label">Colour</span>
          {filters.data.colors.filter((c) => c !== 'mixed').map((c) => (
            <button key={c} className={`chip chip-color ${state.color === c ? 'chip-on' : ''}`} onClick={() => toggle('color', c)}>
              <i style={{ background: c }} aria-hidden="true" /> {c}
            </button>
          ))}
        </div>
      )}
      <div className="filter-row">
        <label className="check">
          <input type="checkbox" checked={state.availableOnly} onChange={(e) => setState((s) => ({ ...s, availableOnly: e.target.checked }))} />
          Available only
        </label>
        <select value={state.sort} onChange={(e) => setState((s) => ({ ...s, sort: e.target.value }))} aria-label="Sort">
          <option value="popular">Popular</option>
          <option value="price_asc">Price: low to high</option>
          <option value="price_desc">Price: high to low</option>
          <option value="name">Name</option>
        </select>
      </div>
    </div>
  );
}

function useProductQuery(base, state) {
  const params = new URLSearchParams(base);
  const b = BUDGETS.find((x) => x.label === state.budget);
  if (b?.min) params.set('min_price', b.min);
  if (b?.max) params.set('max_price', b.max);
  if (state.color) params.set('color', state.color);
  if (state.tag) params.set('tag', state.tag);
  if (state.availableOnly) params.set('available_only', '1');
  if (state.sort) params.set('sort', state.sort);
  if (state.date) params.set('date', state.date);
  return `/products?${params.toString()}`;
}

export function FlowersHome() {
  const { nameOf } = useApp();
  const cats = useFetch('/categories?department=flowers');
  return (
    <div className="container page">
      <h1>Flowers</h1>
      <Steps current={1} />
      {cats.loading ? <Spinner /> : cats.error ? <ErrorBox message={cats.error} onRetry={cats.reload} /> : (
        <div className="cat-cards">
          {cats.data.map((c) => (
            <Link key={c.id} to={c.slug === 'custom-bulk' ? '/event-planner' : `/flowers/${c.slug}`} className="card cat-card">
              <span className="cat-card-icon" aria-hidden="true"><CatIcon c={c} size={44} /></span>
              <span>
                <strong>{nameOf(c)}</strong>
                <small className="muted">{c.description}</small>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function CategoryPage() {
  const { slug } = useParams();
  const [search] = useSearchParams();
  const { config, nameOf, t } = useApp();
  const today = config?.today;
  const cat = useFetch(`/categories/${slug}`);
  const [state, setState] = useState({ date: null, budget: null, color: null, tag: null, availableOnly: false, sort: 'popular' });
  useEffect(() => {
    if (today && !state.date) setState((s) => ({ ...s, date: today }));
  }, [today, state.date]);
  const path = useProductQuery({ category: slug }, state);
  const products = useFetch(state.date ? path : null);
  // Tags come from the list without a tag chosen, so every tag stays visible after one is tapped
  const [tags, setTags] = useState([]);
  useEffect(() => {
    if (state.tag || !products.data) return;
    const count = new Map();
    products.data.products.forEach((p) => p.occasion_tags.forEach((t) => count.set(t, (count.get(t) || 0) + 1)));
    setTags([...count.keys()].slice(0, 14));
  }, [products.data, state.tag]);
  // A new category starts again with every product shown
  useEffect(() => {
    setState((s) => ({ ...s, tag: null, color: null, budget: null }));
    setTags([]);
  }, [slug]);
  const filtered = !!(state.tag || state.color || state.budget || state.availableOnly);
  const showAll = () => setState((s) => ({ ...s, tag: null, color: null, budget: null, availableOnly: false }));
  const gift = search.get('gift') === '1';

  if (slug === 'custom-bulk') return <Navigate to="/event-planner" replace />;
  if (cat.error) return <div className="container page"><Empty title="Category not found"><Link to="/" className="btn btn-primary">Go home</Link></Empty></div>;

  return (
    <div className="container page">
      <nav className="crumbs" aria-label="Breadcrumb"><Link to="/flowers">Flowers</Link> › <span>{cat.data ? nameOf(cat.data) : '…'}</span></nav>
      <div className="page-head">
        <h1>{cat.data?.icon} {cat.data ? nameOf(cat.data) : ''}</h1>
        {cat.data?.description && <p className="muted">{cat.data.description}</p>}
      </div>
      {gift && <div className="alert alert-info">🎁 Pick a bouquet — at checkout choose <strong>Send as a gift</strong> to add the recipient, a message card (English or Telugu) and hide the price.</div>}
      <PoojaCards categorySlug={slug} heading={{ en: '🪔 Big pooja? Get your price', te: '🪔 పెద్ద పూజా? మీ ధర తెలుసుకోండి' }} />
      <Steps current={2} />
      {today && <Filters department="flowers" state={state} setState={setState} today={today} />}
      {tags.length > 1 && (
        <div className="filter-row tags-row" role="group" aria-label="Occasion">
          <button className={`chip chip-sm chip-all ${!state.tag ? 'chip-on' : ''}`} aria-pressed={!state.tag} onClick={() => setState((s) => ({ ...s, tag: null }))}>
            {t('all')}
          </button>
          {tags.map((tg) => (
            <button key={tg} className={`chip chip-sm ${state.tag === tg ? 'chip-on' : ''}`} aria-pressed={state.tag === tg} onClick={() => setState((s) => ({ ...s, tag: s.tag === tg ? null : tg }))}>
              #{tg.replace(/-/g, ' ')}
            </button>
          ))}
        </div>
      )}
      {products.loading ? <Spinner /> : products.error ? <ErrorBox message={products.error} onRetry={products.reload} /> : (
        <ProductGrid products={products.data?.products} empty={(
          <Empty title="No matching flowers">
            Try another budget or date.
            {filtered && <div style={{ marginTop: 12 }}><button className="btn btn-primary" onClick={showAll}>{t('show_all_items')}</button></div>}
          </Empty>
        )} />
      )}
    </div>
  );
}

export function FruitsPage() {
  const { config, fruitsEnabled } = useApp();
  const today = config?.today;
  const [state, setState] = useState({ date: null, budget: null, availableOnly: false, sort: 'popular' });
  useEffect(() => {
    if (today && !state.date) setState((s) => ({ ...s, date: today }));
  }, [today, state.date]);
  const path = useProductQuery({ department: 'fruits' }, state);
  const products = useFetch(fruitsEnabled && state.date ? path : null);

  if (config && !fruitsEnabled) return <Navigate to="/" replace />;
  return (
    <div className="container page">
      <div className="page-head">
        <h1><span className="title-icon title-icon-fruits"><Icon name="fruit" size={24} /></span> Fruits</h1>
        <p className="muted">Daily and seasonal fruits, pooja fruit packs, gift baskets and trays for functions.</p>
      </div>
      {today && <Filters department="fruits" state={state} setState={setState} today={today} />}
      {products.loading ? <Spinner /> : products.error ? <ErrorBox message={products.error} onRetry={products.reload} /> : (
        <ProductGrid products={products.data?.products} empty={<Empty icon="🍎" title="No fruits available">Please check back later.</Empty>} />
      )}
    </div>
  );
}

export function SearchPage() {
  const [params] = useSearchParams();
  const q = params.get('q') || '';
  const products = useFetch(q ? `/products?q=${encodeURIComponent(q)}` : null);
  return (
    <div className="container page">
      <h1>Results for “{q}”</h1>
      {products.loading ? <Spinner /> : products.error ? <ErrorBox message={products.error} /> : (
        <ProductGrid
          products={products.data?.products}
          empty={<Empty icon="🔍" title="No products found">Try “jasmine”, “rose”, “pooja” or “bouquet”.</Empty>}
        />
      )}
    </div>
  );
}
