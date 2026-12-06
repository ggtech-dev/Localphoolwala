import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../store.jsx';
import { useFetch, Spinner, Steps, ProductCard, CatIcon, Scroller } from '../components.jsx';
import { Icon } from '../icons.jsx';
import { inr, unitName } from '../format.js';

// Main categories shown as product rows on the home page, in this order
const HOME_ROWS = ['loose-flowers', 'garlands', 'pooja-leaves', 'daily-pooja', 'bouquets', 'god-seasonal-flowers'];

export default function Home() {
  const { t, nameOf, fruitsEnabled, config, lang } = useApp();
  const cats = useFetch('/categories?department=flowers');
  // Payment text follows Admin → Settings (UPI on/off)
  const upiOn = (config?.payment_methods || []).some((m) => m.code === 'upi');
  const showcase = useFetch('/products?department=flowers&limit=30');
  const collections = useFetch('/collections');
  const fruitPeek = useFetch(fruitsEnabled ? '/products?department=fruits&limit=6' : null);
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
            <h1>{lang === 'te' ? t('hero_title') : (config?.store?.tagline || t('hero_title'))}</h1>
            <p className="hero-sub">{t('hero_sub')}</p>
            <div className="hero-ctas">
              <a href="#purposes" className="btn btn-light btn-lg">{t('hero_cta')} <Icon name="arrow" size={18} /></a>
              {fruitsEnabled && <Link to="/fruits" className="btn btn-glass btn-lg"><Icon name="fruit" size={18} /> {t('hero_cta_fruits')}</Link>}
            </div>
            <ul className="hero-points">
              <li><Icon name="chat" size={16} /> {t('hero_pt_chat')}</li>
              <li><Icon name="clock" size={16} /> {t('hero_pt_time')}</li>
              <li><Icon name="wallet" size={16} /> {t(upiOn ? 'hero_pt_cash_upi' : 'hero_pt_cash')}</li>
            </ul>
          </div>
          {heroImages.length >= 4 ? <HeroShowcase items={heroImages} /> : <HeroBloom />}
        </div>
      </section>

      <div className="container">
        <section className="section section-first" id="purposes">
          <h2 className="section-title">{t('all_categories')}</h2>
          {cats.loading ? <Spinner /> : (
            <div className="cat-grid">
              {(cats.data || []).filter((c) => c.show_on_home !== false).map((c) => (
                <Link key={c.id} to={c.slug === 'custom-bulk' ? '/event-planner' : `/flowers/${c.slug}`} className="cat-tile">
                  <span className="cat-tile-icon" aria-hidden="true"><CatIcon c={c} size={44} /></span>
                  <span className="cat-tile-name">{nameOf(c)}</span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <PromoCarousel />

        {/* Everyday flowers first: one row per main category (names, pictures, prices from Admin) */}
        {HOME_ROWS.map((slug) => <CategoryRow key={slug} cat={(cats.data || []).find((c) => c.slug === slug)} slug={slug} />)}


        {(collections.data || []).filter((c) => c.products.length).map((c) => (
          <section className="section" key={c.id}>
            <div className="section-head">
              <div>
                <span className="eyebrow">Festival special</span>
                <h2 className="section-title">{nameOf(c)}</h2>
                {c.description && <p className="muted">{c.description}</p>}
              </div>
            </div>
            <Scroller>
              {c.products.map((p) => <div className="scroller-item" key={p.id}><ProductCard p={p} /></div>)}
            </Scroller>
          </section>
        ))}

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

        <section className="how card pad">
          <h2 className="h3">{t('how_it_works')}</h2>
          <Steps current={1} />
        </section>

        <Link to="/event-planner" className="banner banner-event">
          <span className="banner-media" aria-hidden="true"><span className="banner-icon"><Icon name="calendar" size={28} /></span></span>
          <span className="banner-text">
            <strong>{t('event_planner')}</strong>
            <span>{t('event_planner_sub')}</span>
          </span>
          <span className="banner-cta"><Icon name="arrow" size={20} /></span>
        </Link>

        <section className="trust" aria-label="Why order with us">
          <div className="t-fresh"><span className="trust-icon"><Icon name="leaf" /></span><strong>{t('trust_fresh')}</strong><small>{t('trust_fresh_sub')}</small></div>
          <div className="t-time"><span className="trust-icon"><Icon name="clock" /></span><strong>{t('trust_time')}</strong><small>{t('trust_time_sub')}</small></div>
          <div className="t-swap"><span className="trust-icon"><Icon name="shield" /></span><strong>{t('trust_swap')}</strong><small>{t('trust_swap_sub')}</small></div>
          <div className="t-pay"><span className="trust-icon"><Icon name="wallet" /></span><strong>{t(upiOn ? 'trust_pay_upi' : 'trust_pay')}</strong><small>{t('trust_pay_sub')}</small></div>
        </section>
      </div>
    </div>
  );
}

function CategoryRow({ cat, slug }) {
  const { t, nameOf } = useApp();
  const list = useFetch(`/products?department=flowers&category=${slug}&limit=12`);
  const products = list.data?.products || [];
  if (!cat || (!list.loading && !products.length)) return null;
  return (
    <section className="section home-row">
      <div className="section-head">
        <h2 className="section-title">
          <span className="row-icon" aria-hidden="true"><CatIcon c={cat} size={30} /></span> {nameOf(cat)}
        </h2>
        <Link to={`/flowers/${slug}`} className="link link-arrow">{t('see_all')} <Icon name="chevron" size={16} /></Link>
      </div>
      {list.loading ? <Spinner /> : (
        <Scroller>
          {products.map((p) => <div className="scroller-item" key={p.id}><ProductCard p={p} /></div>)}
        </Scroller>
      )}
    </section>
  );
}

/** Advertisement banners from Admin → Home banners: swipe on phones, changes by itself every 6 seconds. */
function PromoCarousel() {
  const { lang } = useApp();
  const banners = useFetch('/home-banners');
  const list = banners.data || [];
  const track = useRef(null);
  const [idx, setIdx] = useState(0);
  const paused = useRef(false);

  const go = (i) => {
    const el = track.current;
    if (!el || !list.length) return;
    const n = (i + list.length) % list.length;
    el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' });
  };
  // Follow the customer's swipe
  const onScroll = () => {
    const el = track.current;
    if (el) setIdx(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
  };
  useEffect(() => {
    if (list.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = setInterval(() => { if (!paused.current && !document.hidden) go(idx + 1); }, 6000);
    return () => clearInterval(timer);
  }, [list.length, idx]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!list.length) return null;
  const te = lang === 'te';
  return (
    <section className="promo" aria-roledescription="carousel" aria-label="Offers"
      onMouseEnter={() => { paused.current = true; }} onMouseLeave={() => { paused.current = false; }}
      onTouchStart={() => { paused.current = true; }} onTouchEnd={() => { setTimeout(() => { paused.current = false; }, 4000); }}>
      <div className="promo-track" ref={track} onScroll={onScroll}>
        {list.map((b, i) => (
          <Link key={b.id} to={b.link_url} className={`promo-slide promo-${b.theme}${b.deity_image ? ' has-deity' : ''}`} aria-roledescription="slide" aria-label={`${i + 1} of ${list.length}: ${b.title}`}>
            <div className="promo-text">
              <span className="promo-eyebrow">🪔 {te ? 'సీజన్ ప్రత్యేకం' : 'Season special'}</span>
              <h2 className="promo-title" lang={te && b.title_te ? 'te' : undefined}>{te && b.title_te ? b.title_te : b.title}</h2>
              {!te && b.title_te && <p className="promo-title-te" lang="te">{b.title_te}</p>}
              {(te ? b.subtitle_te || b.subtitle : b.subtitle) && <p className="promo-sub">{te ? b.subtitle_te || b.subtitle : b.subtitle}</p>}
              <span className="promo-cta">{b.cta_label} <Icon name="arrow" size={18} /></span>
            </div>
            {b.deity_image ? (
              <div className="promo-deity-wrap" aria-hidden="true">
                <div className="promo-deity"><img src={b.deity_image} alt="" loading={i === 0 ? 'eager' : 'lazy'} /></div>
                {b.images.length > 0 && (
                  <div className="promo-minis">
                    {b.images.slice(0, 3).map((src) => <img key={src} src={src} alt="" loading="lazy" />)}
                  </div>
                )}
              </div>
            ) : b.images.length > 0 && (
              <div className={`promo-photos n${Math.min(b.images.length, 4)}`} aria-hidden="true">
                {b.images.slice(0, 4).map((src, k) => <img key={src} src={src} alt="" loading={i === 0 && k === 0 ? 'eager' : 'lazy'} />)}
              </div>
            )}
          </Link>
        ))}
      </div>
      {list.length > 1 && (
        <div className="promo-dots">
          {list.map((b, i) => <button key={b.id} type="button" className={i === idx ? 'on' : ''} aria-label={`Show banner ${i + 1}`} onClick={() => go(i)} />)}
        </div>
      )}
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
