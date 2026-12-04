import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../store.jsx';
import { useFetch, ProductGrid, Spinner, Steps, ProductCard, useReorder, CatIcon, GiftIcon } from '../components.jsx';
import { Icon } from '../icons.jsx';
import { inr, fmtDate, STATUS_TEXT, unitName } from '../format.js';

export default function Home() {
  const { t, nameOf, fruitsEnabled, customer, config } = useApp();
  const cats = useFetch('/categories?department=flowers');
  const featured = useFetch('/products?department=flowers&featured=1&limit=8');
  const showcase = useFetch('/products?department=flowers&limit=30');
  const collections = useFetch('/collections');
  const fruitPeek = useFetch(fruitsEnabled ? '/products?department=fruits&limit=6' : null);
  const purposes = (cats.data || []).filter((c) => c.is_purpose);
  const isPhoto = (p) => p.image_url && !p.image_url.endsWith('.svg');
  // Hero photos: available flowers with real photos (loose flowers, dandalu, festival sets come first)
  const heroImages = (showcase.data?.products || []).filter((p) => isPhoto(p) && p.availability?.available).slice(0, 8);
  const fruitImages = (fruitPeek.data?.products || []).filter(isPhoto).slice(0, 3);

  return (
    <div className="page page-home">
      <section className="hero">
        <div className="container hero-inner">
          <div className="hero-copy">
            <span className="hero-kicker"><Icon name="sparkle" size={16} /> {t('hero_kicker')}</span>
            <h1>{config?.store?.tagline || 'Fresh flowers for every occasion'}</h1>
            <p className="hero-sub">Vidi poolu, dandalu, pooja sets and bouquets — delivered fresh across Siddipet. Choose what you need flowers for and we will show the right items and delivery times.</p>
            <div className="hero-ctas">
              <a href="#purposes" className="btn btn-light btn-lg">{t('hero_cta')} <Icon name="arrow" size={18} /></a>
              {fruitsEnabled && <Link to="/fruits" className="btn btn-glass btn-lg"><Icon name="fruit" size={18} /> {t('hero_cta_fruits')}</Link>}
            </div>
            <ul className="hero-points">
              <li><Icon name="chat" size={16} /> Order online or on WhatsApp</li>
              <li><Icon name="clock" size={16} /> 45-min delivery in Siddipet Town</li>
              <li><Icon name="wallet" size={16} /> Cash on delivery or UPI</li>
            </ul>
          </div>
          {heroImages.length >= 4 ? <HeroShowcase items={heroImages} /> : <HeroBloom />}
        </div>
      </section>

      <div className="container">
        <section className="section section-first" id="purposes">
          <div className="section-head">
            <h2 className="section-title">{t('what_for')}</h2>
          </div>
          {cats.loading ? <Spinner /> : (
            <div className="purpose-grid">
              {purposes.map((c) => (
                <Link key={c.id} to={`/flowers/${c.slug}`} className="purpose-tile">
                  <span className={`purpose-icon ${c.image_url ? 'has-img' : ''}`} aria-hidden="true"><CatIcon c={c} size={52} /></span>
                  <span className="purpose-name">{nameOf(c)}</span>
                </Link>
              ))}
              <Link to="/flowers/bouquets?gift=1" className="purpose-tile purpose-gift">
                <span className="purpose-icon purpose-icon-svg has-img" aria-hidden="true"><GiftIcon size={52} /></span>
                <span className="purpose-text">
                  <span className="purpose-name">{t('send_gift')}</span>
                  <span className="purpose-sub">{t('send_gift_sub')}</span>
                </span>
                <Icon name="chevron" size={18} className="purpose-chev" />
              </Link>
            </div>
          )}
        </section>

        <section className="how card pad">
          <h2 className="h3">{t('how_it_works')}</h2>
          <Steps current={1} />
        </section>

        {customer && <ReorderStrip />}

        {fruitsEnabled && (
          <Link to="/fruits" className="banner banner-fruits">
            <span className="banner-media" aria-hidden="true">
              {fruitImages.length
                ? fruitImages.map((p) => <img key={p.id} src={p.image_url} alt="" />)
                : <span className="banner-icon"><Icon name="fruit" size={28} /></span>}
            </span>
            <span className="banner-text">
              <strong>{t('fruits_now')}</strong>
              <span>{t('fruits_now_sub')}</span>
            </span>
            <span className="banner-cta"><Icon name="arrow" size={20} /></span>
          </Link>
        )}

        {(collections.data || []).filter((c) => c.products.length).map((c) => (
          <section className="section" key={c.id}>
            <div className="section-head">
              <div>
                <span className="eyebrow">Festival special</span>
                <h2 className="section-title">{nameOf(c)}</h2>
                {c.description && <p className="muted">{c.description}</p>}
              </div>
            </div>
            <div className="scroller">
              {c.products.map((p) => <div className="scroller-item" key={p.id}><ProductCard p={p} /></div>)}
            </div>
          </section>
        ))}

        <section className="section">
          <div className="section-head">
            <h2 className="section-title">{t('featured')}</h2>
            <Link to="/flowers" className="link link-arrow">{t('see_all')} <Icon name="chevron" size={16} /></Link>
          </div>
          {featured.loading ? <Spinner /> : <ProductGrid products={featured.data?.products} />}
        </section>

        <Link to="/event-planner" className="banner banner-event">
          <span className="banner-media" aria-hidden="true"><span className="banner-icon"><Icon name="calendar" size={28} /></span></span>
          <span className="banner-text">
            <strong>{t('event_planner')}</strong>
            <span>{t('event_planner_sub')}</span>
          </span>
          <span className="banner-cta"><Icon name="arrow" size={20} /></span>
        </Link>

        <section className="section">
          <h2 className="section-title">{t('all_categories')}</h2>
          <div className="cat-list">
            {(cats.data || []).map((c) => (
              <Link key={c.id} to={c.slug === 'custom-bulk' ? '/event-planner' : `/flowers/${c.slug}`} className="cat-chip">
                <span className="cat-chip-icon" aria-hidden="true"><CatIcon c={c} size={22} /></span> {nameOf(c)}
              </Link>
            ))}
          </div>
        </section>

        <section className="trust" aria-label="Why order with us">
          <div><span className="trust-icon"><Icon name="leaf" /></span><strong>{t('trust_fresh')}</strong><small>{t('trust_fresh_sub')}</small></div>
          <div><span className="trust-icon"><Icon name="clock" /></span><strong>{t('trust_time')}</strong><small>{t('trust_time_sub')}</small></div>
          <div><span className="trust-icon"><Icon name="shield" /></span><strong>{t('trust_swap')}</strong><small>{t('trust_swap_sub')}</small></div>
          <div><span className="trust-icon"><Icon name="wallet" /></span><strong>{t('trust_pay')}</strong><small>{t('trust_pay_sub')}</small></div>
        </section>
      </div>
    </div>
  );
}

function ReorderStrip() {
  const { t } = useApp();
  const orders = useFetch('/me/orders');
  const { reorder, busy } = useReorder();
  const recent = (orders.data || []).filter((o) => !['cancelled', 'rejected'].includes(o.status)).slice(0, 3);
  if (!recent.length) return null;

  return (
    <section className="section">
      <h2 className="section-title"><Icon name="repeat" size={20} /> {t('reorder_title')}</h2>
      <div className="reorder-list">
        {recent.map((o) => (
          <div key={o.id} className="card reorder-card">
            <div>
              <strong>{o.items?.slice(0, 2).map((i) => i.name).join(', ')}{o.items?.length > 2 ? ` +${o.items.length - 2}` : ''}</strong>
              <p className="muted small">{fmtDate(o.created_at)} · {inr(o.total)} · {STATUS_TEXT[o.status]}</p>
            </div>
            <button className="btn btn-primary btn-sm" onClick={() => reorder(o.id)} disabled={busy === o.id}>{busy === o.id ? '…' : t('reorder')}</button>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Desktop hero: a round "pooja plate" photo that changes every few seconds, in a slowly turning golden ring,
 *  with small round photos floating around it and the flower's name + price underneath. */
function HeroShowcase({ items }) {
  const { nameOf } = useApp();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const id = setInterval(() => setI((n) => (n + 1) % items.length), 3800);
    return () => clearInterval(id);
  }, [items.length]);
  const cur = items[i];
  const orbit = [1, 2, 3].map((k) => items[(i + k) % items.length]);
  return (
    <div className="hero-art hero-showcase">
      <div className="plate-ring" aria-hidden="true" />
      <div className="plate">
        {items.map((p, n) => <img key={p.id} src={p.image_url} alt={n === i ? nameOf(p) : ''} className={n === i ? 'on' : ''} />)}
      </div>
      {orbit.map((p, k) => (
        <button key={k} type="button" className={`orbit orbit-${k}`} onClick={() => setI(items.indexOf(p))} aria-label={`Show ${nameOf(p)}`}>
          <img src={p.image_url} alt="" />
        </button>
      ))}
      <Link to={`/p/${cur.slug}`} className="plate-caption" key={cur.id}>
        <strong>{nameOf(cur)}</strong>
        {cur.name_te && nameOf(cur) !== cur.name_te && <span lang="te">{cur.name_te}</span>}
        <em>{inr(cur.display_per ? cur.display_price : cur.price)} / {cur.display_per || unitName(cur.unit)}</em>
      </Link>
    </div>
  );
}


/** Decorative marigold (banthi) for the hero, used until real flower photos are uploaded */
function HeroBloom() {
  const ring = (n, offset = 0) => Array.from({ length: n }, (_, i) => offset + (360 / n) * i);
  return (
    <div className="hero-art hero-bloom" aria-hidden="true">
      <svg viewBox="-100 -100 200 200" width="300" height="300">
        <g className="hb-outer">{ring(16).map((a) => <ellipse key={a} cx="0" cy="-64" rx="17" ry="30" transform={`rotate(${a})`} fill="#f59e0b" />)}</g>
        <g>{ring(16, 11).map((a) => <ellipse key={a} cx="0" cy="-48" rx="15" ry="26" transform={`rotate(${a})`} fill="#fbbf24" />)}</g>
        <g>{ring(14, 5).map((a) => <ellipse key={a} cx="0" cy="-32" rx="12" ry="20" transform={`rotate(${a})`} fill="#fcd34d" />)}</g>
        <g>{ring(12, 15).map((a) => <ellipse key={a} cx="0" cy="-18" rx="9" ry="14" transform={`rotate(${a})`} fill="#f97316" />)}</g>
        <circle r="13" fill="#c2410c" />
        <circle r="6" fill="#7c2d12" />
      </svg>
    </div>
  );
}
