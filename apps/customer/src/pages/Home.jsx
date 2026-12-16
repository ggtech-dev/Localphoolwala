// Home page: the original LocalPhoolwala shop front page (hero with the turning pooja plate, all categories,
// one row per main category with the season banner, daily-flower plan and fruits banner spaced out between the rows,
// how it works, trust badges), ported from customer-web/src/pages/Home.jsx.
// Marketplace change: every price is the LOWEST price among the flower shops near the customer;
// tapping a flower opens the page that compares every shop's price and photo.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '@phoolwala/shared/hooks.js';
import { api } from '../api.js';
import { useStore, locQuery } from '../store.jsx';
import { Icon } from '../site/icons.jsx';
import { Spinner, Steps, ProductCard, CatIcon, Scroller, inr, perText, feeSlabs, PARTNER } from '../site/components.jsx';
import { activeBanners } from '../site/banners.js';
import { SubscribeActionCard, MyPlanOnly, ActPhotos } from './Subscribe.jsx';

const isPhotoUrl = (u) => Boolean(u) && !u.endsWith('.svg');

// Main categories shown as product rows on the home page, in this order (same as the original shop)
// Each flower appears in ONE row only (the first row it belongs to), so the page never repeats itself.
const HOME_ROWS = ['loose-flowers', 'garlands', 'pooja-leaves', 'daily-pooja', 'bouquets'];

export default function Home() {
  const { t, nameOf, lang, location, setDept } = useStore();
  useEffect(() => setDept('flowers'), [setDept]);
  const catalog = useData(() => api.get(`/public/catalog?${locQuery(location)}`), [location?.lat, location?.lng]);
  const all = catalog.data;
  // The home page is the Flowers tab; fruits have their own tab (/fruits) and the green banner below
  const c = useMemo(() => (all ? {
    ...all,
    categories: all.categories.filter((x) => (x.department || 'flowers') === 'flowers'),
    products: all.products.filter((p) => (p.department || 'flowers') === 'flowers'),
  } : null), [all]);
  const topPhotos = (dept) => (all?.products || []).filter((p) => p.department === dept && isPhotoUrl(p.image_url)).sort((a, b) => Number(b.shop_count) - Number(a.shop_count)).slice(0, 3);
  const fruitImages = topPhotos('fruits');
  const poojaImages = topPhotos('pooja');
  const isPhoto = (p) => isPhotoUrl(p.image_url);
  const sells = (p) => Number(p.shop_count) > 0;
  // Products sold nearby first (the API already orders them), cheapest shop price on each
  const inCat = useMemo(() => {
    const m = new Map();
    for (const cat of c?.categories || []) m.set(cat.slug, (c.products || []).filter((p) => p.category_ids?.includes(cat.id)));
    return m;
  }, [c]);
  // Rows in order; a flower already shown in an earlier row is left out of the later ones
  const homeRows = useMemo(() => {
    const seen = new Set(); const out = {};
    for (const slug of HOME_ROWS) {
      const list = (inCat.get(slug) || []).filter((p) => !seen.has(p.id)).slice(0, 12);
      list.forEach((p) => seen.add(p.id));
      out[slug] = list;
    }
    return out;
  }, [inCat]);
  const rowsOf = (slugs) => slugs.filter((slug) => (homeRows[slug] || []).length >= 2)
    .map((slug) => <CategoryRow key={slug} cat={c.categories.find((x) => x.slug === slug)} products={homeRows[slug]} />);
  // "Most popular" photo cards: a real photo of the best-selling item in each, nearby shops first
  const popular = useMemo(() => {
    const cats = all?.categories || []; const prods = all?.products || [];
    const photo = (filter) => prods.filter((p) => isPhotoUrl(p.image_url) && filter(p)).sort((a, b) => Number(b.shop_count) - Number(a.shop_count))[0]?.image_url;
    const inCatSlug = (slug) => { const k = cats.find((x) => x.slug === slug); return k ? (p) => p.category_ids?.includes(k.id) : () => false; };
    const catImg = (slug) => cats.find((x) => x.slug === slug)?.image_url;
    const catName = (slug, fb) => { const k = cats.find((x) => x.slug === slug); return k ? nameOf(k) : fb; };
    return [
      { k: 'loose', to: '/category/loose-flowers', title: t('pop_loose_title'), sub: t('pop_loose'), img: photo(inCatSlug('loose-flowers')) },
      { k: 'garlands', to: '/category/garlands', title: t('pop_garlands_title'), sub: t('pop_garlands'), img: photo((p) => inCatSlug('garlands')(p) && p.slug !== 'jasmine-malle-string') || photo(inCatSlug('garlands')) },
      { k: 'pooja', to: '/pooja', title: t('pooja_tab'), sub: t('pop_pooja'), img: photo((p) => p.department === 'pooja') || catImg('pooja-daily') },
      { k: 'kits', to: '/pooja?tab=kits', title: t('pop_kits_title'), sub: t('pop_kits'), img: catImg('pooja-kits') },
      { k: 'fruits', to: '/fruits', title: t('fruits'), sub: t('pop_fruits'), img: photo((p) => p.department === 'fruits') },
      { k: 'bouquets', to: '/category/bouquets', title: catName('bouquets', 'Bouquets'), sub: t('pop_bouquets'), img: photo(inCatSlug('bouquets')) },
    ];
  }, [all, nameOf, t]);

  return (
    <div className="page page-home">
      <div className="container">
        {/* Content first (no tall banner): greeting, two action cards, popular photo cards, one trust line */}
        <section className="home-top">
          <h1 className="home-hello">{greeting(lang)} <img className="hello-3d" src="/media/namaste-3d-classic.png" alt="" aria-hidden="true" width="40" height="40" /></h1>
          <p className="home-ask">{t('home_ask')}</p>
          <div className="act-grid">
            <SubscribeActionCard />
            <div className="act-card act-combo">
              <span className="act-tag">{t('combo_tag')}</span>
              <ActPhotos imgs={[popular[1]?.img, popular[4]?.img, popular[2]?.img].filter(Boolean)} />
              <strong className="act-title">{t('combo_title')}</strong>
              <span className="act-sub-line">{t('combo_sub')}</span>
              <span className="act-btns">
                <a href="#popular" className="act-btn">{t('combo_cta')}</a>
                <Link to="/shops" className="act-btn act-btn-ghost">{t('combo_shops')}</Link>
              </span>
            </div>
          </div>
        </section>

        <section className="section popular" id="popular">
          <h2 className="home-h2">{t('popular_title')}</h2>
          <div className="pop-grid">
            {popular.map((x) => (
              <Link key={x.k} to={x.to} className="pop-card">
                <span className="pop-photo">{x.img ? <img src={x.img} alt="" loading="lazy" /> : <Icon name="flower" size={34} />}</span>
                <span className="pop-text"><b>{x.title}</b><small>{x.sub}</small></span>
              </Link>
            ))}
          </div>
        </section>

        {(() => {
          const trust = (
            <span className="trust-items">
              <span><Icon name="shield" size={17} /> {t('hero_pt_verified')}</span>
              <span><Icon name="leaf" size={17} /> {t('hero_pt_fresh')}</span>
              <span><Icon name="wallet" size={17} /> {t('hero_pt_cash_upi')}</span>
            </span>
          );
          return c?.franchise
            ? <DeliveryCharges franchise={c.franchise} lang={lang} trust={trust} />
            : <div className="info-strip info-plain" aria-label="Why order with us">{trust}</div>;
        })()}

        {c && !c.franchise && (
          <div className="alert alert-warn" style={{ marginTop: 16 }}>
            <span>📍 <b>We are not in this area yet.</b> LocalPhoolwala is coming to more cities soon. You can still look around the flowers.</span>
          </div>
        )}

        <section className="section home-cats" id="purposes">
          <h2 className="home-h2">{t('home_cats_title')}</h2>
          {!c ? <Spinner /> : (
            <div className="cat-grid">
              {c.categories.filter((x) => x.product_ids?.length).map((cat) => (
                <Link key={cat.id} to={`/category/${cat.slug}`} className="cat-tile">
                  <span className="cat-tile-icon" aria-hidden="true"><CatIcon c={cat} size={44} /></span>
                  <span className="cat-tile-name">{nameOf(cat)}</span>
                </Link>
              ))}
            </div>
          )}
        </section>


        {/* Flowers first, adverts spaced out between the rows — never two big boxes back to back.
            One row per main category; each card shows the lowest price among nearby shops. */}
        {c && rowsOf(HOME_ROWS.slice(0, 1))}

        {c && <PromoCarousel inCat={inCat} lang={lang} />}

        {c && rowsOf(HOME_ROWS.slice(1, 2))}

        {/* Monthly daily-pooja-flower plan: the advert, or the customer's own plan when they have one */}
        <MyPlanOnly />

        {c && rowsOf(HOME_ROWS.slice(2, 4))}

        <div className="banner-pair">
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
        <Link to="/pooja" className="banner banner-pooja">
          <span className="banner-media" aria-hidden="true">
            {poojaImages.length
              ? poojaImages.map((p) => <img key={p.id} src={p.image_url} alt="" />)
              : <span className="banner-icon"><Icon name="temple" size={28} /></span>}
          </span>
          <span className="banner-text">
            <strong>{t('pooja_banner')}</strong>
            <span>{t('pooja_banner_sub')}</span>
          </span>
          <span className="banner-cta"><Icon name="arrow" size={20} /></span>
        </Link>
        </div>

        {c && rowsOf(HOME_ROWS.slice(4))}

        <section className="how card pad">
          <h2 className="section-title">{t('how_it_works')}</h2>
          <Steps current={1} />
        </section>

        <Link to="/category/functions" className="banner banner-event">
          <span className="banner-media" aria-hidden="true"><span className="banner-icon"><Icon name="calendar" size={28} /></span></span>
          <span className="banner-text">
            <strong>{t('event_planner')}</strong>
            <span>{t('event_planner_sub')}</span>
          </span>
          <span className="banner-cta"><Icon name="arrow" size={20} /></span>
        </Link>

        <Grow />
      </div>
    </div>
  );
}

/** "Grow with LocalPhoolwala": shops, riders and new towns can join */
function Grow() {
  const { t } = useStore();
  const config = useData(() => api.get('/public/config'), []);
  const town = PARTNER.town(config.data?.support_phone);
  const cards = [
    { k: 'shop', icon: 'store', href: PARTNER.shop, title: t('grow_shop'), sub: t('grow_shop_sub'), cta: t('grow_shop_cta') },
    { k: 'rider', icon: 'bike', href: PARTNER.rider, title: t('grow_rider'), sub: t('grow_rider_sub'), cta: t('grow_rider_cta') },
    ...(town ? [{ k: 'town', icon: 'pin', href: town, title: t('grow_town'), sub: t('grow_town_sub'), cta: t('grow_town_cta'), ext: true }] : []),
  ];
  return (
    <section className="section grow" aria-labelledby="grow-title">
      <h2 className="section-title" id="grow-title">{t('grow_title')}</h2>
      <p className="grow-lead muted">{t('grow_lead')}</p>
      <div className={`grow-grid n${cards.length}`}>
        {cards.map((c) => (
          <a key={c.k} href={c.href} className={`grow-card grow-${c.k}`} {...(c.ext ? { target: '_blank', rel: 'noreferrer' } : {})}>
            <span className="grow-icon" aria-hidden="true"><Icon name={c.icon} size={24} /></span>
            <strong>{c.title}</strong>
            <span className="grow-sub">{c.sub}</span>
            <span className="grow-cta">{c.cta} <Icon name="arrow" size={16} /></span>
          </a>
        ))}
      </div>
    </section>
  );
}

/** Delivery charges as ONE slim line ("🛵 Delivery ₹29 – ₹69 by order size · See details"); tap to open the full table */
function DeliveryCharges({ franchise, lang, trust }) {
  const rows = feeSlabs(franchise);
  if (!rows.length) return null;
  const te = lang === 'te';
  const fees = rows.map((r) => Number(r.fee));
  const lo = Math.min(...fees); const hi = Math.max(...fees);
  return (
    <details className="fee-line info-strip">
      <summary>
        {trust}
        <span className="fee-line-icon" aria-hidden="true">🛵</span>
        <span className="fee-line-text">
          {rows.length > 1
            ? (te ? <>డెలివరీ <b>{inr(lo)} – {inr(hi)}</b> · ఆర్డర్ విలువను బట్టి</> : <>Delivery <b>{inr(lo)} – {inr(hi)}</b> by order size in {franchise.name}</>)
            : (te ? <>డెలివరీ <b>{inr(lo)}</b> ప్రతి ఆర్డర్‌కు</> : <>Delivery <b>{inr(lo)}</b> per order in {franchise.name}</>)}
        </span>
        <span className="fee-line-more">{te ? 'వివరాలు' : 'See details'}</span>
      </summary>
      <div className="fee-line-body">
        <p className="muted small">{te ? 'ఒక్కో ఆర్డర్‌కు ఒకే ఛార్జీ, మీరు ఏ షాప్ ఎంచుకున్నా' : 'One charge per order, whichever shop you choose'}</p>
        <div className={`fee-grid n${rows.length}`}>
          {rows.map((r, i) => (
            <div key={r.label} className={`fee-tile ${i === 0 ? 'first' : ''}`}>
              <span className="fee-range">{r.label}</span>
              <strong className="fee-amt">{inr(r.fee)}</strong>
              <span className="fee-per">{te ? 'డెలివరీ' : 'delivery'}</span>
            </div>
          ))}
        </div>
      </div>
    </details>
  );
}

function CategoryRow({ cat, products }) {
  const { t, nameOf } = useStore();
  if (!cat || !products.length) return null;
  return (
    <section className="section home-row">
      <div className="section-head">
        <h2 className="section-title">
          <span className="row-icon" aria-hidden="true"><CatIcon c={cat} size={30} /></span> {nameOf(cat)}
        </h2>
        <Link to={`/category/${cat.slug}`} className="link link-arrow">{t('see_all')} <Icon name="chevron" size={16} /></Link>
      </div>
      <Scroller>
        {products.map((p) => <div className="scroller-item" key={p.id}><ProductCard p={p} /></div>)}
      </Scroller>
    </section>
  );
}

/** Season banners: swipe on phones, changes by itself every 6 seconds (same look as the original shop). */
function PromoCarousel({ inCat, lang }) {
  const list = useMemo(() => activeBanners().map((b) => ({
    ...b,
    link_url: `/category/${b.category}`,
    images: (inCat.get(b.category) || []).filter((p) => p.image_url && Number(p.shop_count) > 0).slice(0, 4).map((p) => p.image_url),
  })), [inCat]);
  const track = useRef(null);
  const [idx, setIdx] = useState(0);
  const paused = useRef(false);
  const go = (i) => {
    const el = track.current;
    if (!el || !list.length) return;
    el.scrollTo({ left: ((i + list.length) % list.length) * el.clientWidth, behavior: 'smooth' });
  };
  const onScroll = () => { const el = track.current; if (el) setIdx(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); };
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
              <h2 className="promo-title" lang={te ? 'te' : undefined}>{te ? b.title_te : b.title}</h2>
              {!te && <p className="promo-title-te" lang="te">{b.title_te}</p>}
              <p className="promo-sub">{te ? b.subtitle_te : b.subtitle}</p>
              <span className="promo-cta">{b.cta_label} <Icon name="arrow" size={18} /></span>
            </div>
            {b.deity_image ? (
              <div className="promo-deity-wrap" aria-hidden="true">
                <div className="promo-deity"><img src={b.deity_image} alt="" loading={i === 0 ? 'eager' : 'lazy'} /></div>
                {b.images.length > 0 && <div className="promo-minis">{b.images.slice(0, 3).map((src) => <img key={src} src={src} alt="" loading="lazy" />)}</div>}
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

/** The round "pooja plate" photo that changes every few seconds in a slowly turning golden ring, small round photos
 *  around it, and the flower's name + LOWEST nearby price underneath. */
function HeroShowcase({ items }) {
  const { nameOf } = useStore();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const id = setInterval(() => setI((n) => (n + 1) % items.length), 3800);
    return () => clearInterval(id);
  }, [items.length]);
  const cur = items[i % items.length];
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
      <Link to={`/product/${cur.id}`} className="plate-caption" key={cur.id}>
        <strong>{nameOf(cur)}</strong>
        {cur.name_te && nameOf(cur) !== cur.name_te && <span lang="te">{cur.name_te}</span>}
        <em>{inr(cur.min_price)} / {perText(cur)}</em>
      </Link>
    </div>
  );
}

/** Decorative marigold (banthi), used until flower photos are available */
function HeroBloom() {
  const ring = (n, offset = 0) => Array.from({ length: n }, (_, k) => offset + (360 / n) * k);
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

/** "Good morning" by the time of day, in the customer's language */
function greeting(lang) {
  const h = new Date().getHours();
  const i = h < 12 ? 0 : h < 17 ? 1 : 2;
  return (lang === 'te' ? ['శుభోదయం', 'నమస్కారం', 'శుభ సాయంత్రం'] : ['Good morning', 'Good afternoon', 'Good evening'])[i];
}
