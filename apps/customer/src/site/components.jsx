// The original LocalPhoolwala shop look (header with search + తెలుగు + cart, Flowers / Events tabs, toran,
// bottom bar, footer, "Get the app" banner, call / WhatsApp buttons, product cards, scrolling rows),
// ported from customer-web/src/components.jsx. Styles: site.css (generated from the original stylesheet).
// Marketplace changes: product cards show the LOWEST price among nearby shops and open the compare page;
// the delivery location sits next to the logo.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { api } from '../api.js';
import { useStore, locQuery } from '../store.jsx';
import { Icon, Logo } from './icons.jsx';
import { useInstall, installDismissed, dismissInstall } from './pwa.js';
import { gramsText } from '@phoolwala/shared/format.js';

export const STORE = { name: 'LocalPhoolwala', tagline: 'Fresh flowers for every pooja, festival and celebration' };

/** ₹ amount, no paise when whole (₹40, ₹12.50) */
export function inr(value) {
  const n = Number(value || 0);
  const paise = Math.round(n * 100) % 100 !== 0;
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: paise ? 2 : 0, maximumFractionDigits: 2 }).format(n);
}
/** "50 g", "bunch", "garland" — what one unit of the price is */
export const perText = (p) => (p.unit_grams ? gramsText(p.unit_grams) : p.sell_unit && p.sell_unit !== 'piece' ? p.sell_unit : p.unit_label || 'piece');

export const Spinner = ({ label = 'Loading…' }) => (
  <div className="spinner-wrap" role="status"><span className="spinner" aria-hidden="true" /><span>{label}</span></div>
);

export function Steps({ current }) {
  const { t } = useStore();
  const steps = [t('step1'), t('step2'), t('step3')];
  return (
    <ol className="steps" aria-label="Order steps">
      {steps.map((s, i) => (
        <li key={s} className={i + 1 < current ? 'done' : i + 1 === current ? 'active' : ''} aria-current={i + 1 === current ? 'step' : undefined}>
          <span className="step-num">{i + 1 < current ? <Icon name="check" size={14} stroke={3} /> : i + 1}</span>
          <span className="step-label">{s}</span>
        </li>
      ))}
    </ol>
  );
}

export function ProductImage({ src, alt, className = '', icon = 'flower' }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <div className={`img-fallback ${className}`} role="img" aria-label={alt}><Icon name={icon} size={40} stroke={1.4} /></div>;
  return <img className={className} src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}

/**
 * Product card as in the original shop. The price is the LOWEST price among the shops near the customer
 * (shop A ₹10, shop B ₹20, shop C ₹30 → ₹10). Tapping opens the product page with every shop's price and photo.
 */
export function ProductCard({ p }) {
  const { nameOf, lang } = useStore();
  const altName = lang === 'te' ? p.name : p.name_te;
  const available = Number(p.shop_count) > 0 && p.min_price != null;
  const shops = Number(p.shop_count);
  return (
    <Link to={`/product/${p.id}`} className={`card product-card ${available ? '' : 'is-unavailable'}`}>
      <div className="product-img-wrap">
        <ProductImage src={p.image_url} alt={p.name} className="product-img" icon={p.department === 'fruits' ? 'fruit' : p.department === 'pooja' ? 'kalasam' : 'flower'} />
        {available && shops > 1 && <div className="product-flags"><span className="badge badge-info">{shops} shops</span></div>}
      </div>
      <div className="product-body">
        <h3 className="product-name">{nameOf(p)}</h3>
        {altName && altName !== nameOf(p) && <p className="product-alt" lang={lang === 'te' ? 'en' : 'te'}>{altName}</p>}
        {p.unit_label && <p className="product-unit">{p.unit_label}</p>}
        <div className="product-foot">
          {available ? (
            <div className="price" title={shops > 1 ? `Lowest of ${shops} shops near you` : 'Price at the shop near you'}>
              <strong>{inr(p.min_price)}</strong>
              <span className="per">/ {perText(p)}</span>
              {p.mrp && Number(p.mrp) > Number(p.min_price) && <s className="mrp">{inr(p.mrp)}</s>}
            </div>
          ) : <div className="price" />}
          {available
            ? <span className="btn btn-sm btn-primary" aria-hidden="true">{shops > 1 ? 'Compare' : <><Icon name="plus" size={16} stroke={2.4} /> Add</>}</span>
            : <span className="badge badge-muted">Not nearby</span>}
        </div>
      </div>
    </Link>
  );
}

/** A row of cards that scrolls sideways. Computers: ‹ › buttons that move one page. Phones: swipe. */
export function Scroller({ children }) {
  const ref = useRef(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdge({ start: el.scrollLeft <= 2, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 });
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    return () => { el.removeEventListener('scroll', update); ro?.disconnect(); };
  }, [update]);
  const move = (dir) => { const el = ref.current; if (el) el.scrollBy({ left: dir * (el.clientWidth + 14), behavior: 'smooth' }); };
  return (
    <div className="scroller-wrap">
      <div className="scroller" ref={ref}>{children}</div>
      {!edge.start && <button type="button" className="scroller-btn prev" aria-label="Previous" onClick={() => move(-1)}><Icon name="chevron" size={22} /></button>}
      {!edge.end && <button type="button" className="scroller-btn next" aria-label="More" onClick={() => move(1)}><Icon name="chevron" size={22} /></button>}
    </div>
  );
}

/** Category picture with the emoji as fallback */
// Category pictures that ship with the site (a category without its own drawing), and categories whose picture
// is a real photo (shown as a round crop so it sits well next to the drawn ones)
const CAT_ART = { 'karthika-shiva-pooja': '/media/categories/karthika-shiva-pooja.svg' };
const CAT_PHOTO = new Set(['god-seasonal-flowers']);
export function CatIcon({ c, size = 40 }) {
  const [failed, setFailed] = useState(false);
  const src = CAT_ART[c.slug] || c.image_url;
  if (src && !failed) return <img className={`cat-img ${CAT_PHOTO.has(c.slug) ? 'cat-img-photo' : ''}`} src={src} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
  return c.icon || null;
}

/** Delivery charge of the customer's city in rows: ₹1 – ₹250 → ₹29 … (empty = one flat fee) */
export function feeSlabs(f) {
  if (!f) return [];
  const slabs = Array.isArray(f.delivery_fee_slabs) ? f.delivery_fee_slabs : [];
  if (!slabs.length) return [{ label: 'Every order', short: 'every order', fee: Number(f.delivery_fee) }];
  return slabs.map((x, i) => {
    const prev = i ? Number(slabs[i - 1].up_to) : 0;
    const label = x.up_to == null ? `Above ${inr(prev)}` : `${inr(prev + 1)} – ${inr(x.up_to)}`;
    return { label, short: x.up_to == null ? `above ${inr(prev)}` : label, fee: Number(x.fee) };
  });
}

/** Slim moving strip above the header (like the live site). The compare line and the price note are always in both languages. */
function AnnounceStrip({ t }) {
  const items = [
    ['🌸', t('strip_fresh')],
    ['⚖️', 'Compare prices from all shops — pick your shop and order · అన్ని దుకాణాల ధరలు పోల్చండి — మీకు నచ్చిన దుకాణం ఎంచుకుని ఆర్డర్ చేయండి', true],
    ['🏷️', 'Exact prices will be updated soon · కచ్చితమైన ధరలు త్వరలో అప్‌డేట్ అవుతాయి', true],
    ['🛵', t('strip_combo')],
    ['💵', t('strip_cod')],
  ];
  const row = (k) => items.map(([ico, text, strong], i) => (
    <span key={`${k}${i}`} className={`strip-item ${strong ? 'strong' : ''}`}><span aria-hidden="true">{ico}</span> {text}<span className="strip-dot" aria-hidden="true">✦</span></span>
  ));
  return (
    <div className="announce-strip" role="region" aria-label="Announcements">
      <div className="strip-track">
        <div className="strip-run">{row('a')}{row('c')}</div>
        <div className="strip-run" aria-hidden="true">{row('b')}{row('d')}</div>
      </div>
    </div>
  );
}

export function Header({ onLocation }) {
  const { t, lang, setLang, count, location } = useStore();
  const { user } = useSession();
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { onFlowers, onFruits, onPooja } = useDeptTab();
  // The hanging garland is only for the top of the page: it fades away once you scroll, so it never sits over content
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on(); window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  const submit = (e) => {
    e.preventDefault();
    if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
  };
  return (
    <>
    <AnnounceStrip t={t} />
    <header className={`site-header ${scrolled ? 'is-scrolled' : ''}`}>
      <div className="container header-row">
        <Link to="/" className="brand" aria-label="Home">
          <span className="brand-mark"><Logo size={36} /></span>
          <span className="brand-text">
            <span className="brand-name">{/^Local/.test(STORE.name) ? <><span className="bn-local">Local</span><span className="bn-phool">{STORE.name.slice(5)}</span></> : STORE.name}</span>
            <span className="brand-sub"><Icon name="pin" size={12} stroke={2.2} /> Siddipet · Flowers &amp; Fruits</span>
          </span>
        </Link>
        <button type="button" className="loc-pill" onClick={onLocation} aria-label={`Delivery location: ${location?.text || 'choose'}. Change`}>
          <Icon name="pin" size={16} stroke={2.2} />
          <span className="loc-pill-text"><small>Deliver to</small><b>{location?.text || 'Choose location'}</b></span>
          <Icon name="chevron" size={14} />
        </button>
        <form className="search" onSubmit={submit} role="search">
          <Icon name="search" size={18} className="search-icon" />
          <input type="search" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_placeholder')} aria-label="Search products" />
        </form>
        <div className="header-actions">
          <button className="pill-btn lang-btn" onClick={() => setLang(lang === 'en' ? 'te' : 'en')} aria-label="Change language">
            <Icon name="globe" size={17} /> <span>{t('language')}</span>
          </button>
          <Link to="/orders" className="icon-btn hide-mobile track-link" aria-label={t('track_order')}>
            <Icon name="package" />
            <span className="hide-tablet icon-btn-label">{t('track_order')}</span>
          </Link>
          <Link to={user ? '/account' : '/login'} className="icon-btn hide-mobile" aria-label={t('account')}>
            <Icon name="user" />
            <span className="hide-tablet icon-btn-label">{user ? user.name?.split(' ')[0] || t('account') : t('sign_in')}</span>
          </Link>
          <Link to="/cart" className="icon-btn cart-link" aria-label={`${t('cart')}, ${count} items`}>
            <Icon name="cart" />
            <span className="hide-mobile icon-btn-label">{t('cart')}</span>
            {count > 0 && <span className="count-badge">{count}</span>}
          </Link>
        </div>
      </div>
      <div className="container">
        <nav className="dept-tabs" aria-label="Shop departments">
          <NavLink to="/" end className={() => `dept-tab dept-tab-flowers ${onFlowers ? 'active' : ''}`}>
            <span className="dt-ico"><Icon name="flower" size={17} /></span> {t('flowers')}
          </NavLink>
          <NavLink to="/fruits" className={() => `dept-tab dept-tab-fruits ${onFruits ? 'active' : ''}`}>
            <span className="dt-ico"><Icon name="fruit" size={17} /></span> {t('fruits')}
          </NavLink>
          <NavLink to="/pooja" className={() => `dept-tab dept-tab-pooja ${onPooja ? 'active' : ''}`}>
            <span className="dt-ico"><Icon name="temple" size={21} /></span> {t('pooja_tab')}
          </NavLink>
          <NavLink to="/shops" className={({ isActive }) => `dept-tab dept-tab-shops ${isActive ? 'active' : ''}`}>
            <span className="dt-ico"><Icon name="home" size={16} /></span> {t('shops_tab')}
          </NavLink>
          <NavLink to="/category/functions" className={({ isActive }) => `dept-tab dept-tab-events ${isActive ? 'active' : ''}`}>
            <span className="dt-ico"><Icon name="calendar" size={16} /></span> <span className="hide-mobile">{t('events_tab_long')}</span><span className="show-mobile">{t('events_tab')}</span>
          </NavLink>
        </nav>
      </div>
      <div className="toran" aria-hidden="true" />
    </header>
    </>
  );
}

/** Which department tab is lit: Flowers (home, flower categories and flowers), Fruits (/fruits, fruit categories and fruits) or Pooja (/pooja, pooja categories and items) */
function useDeptTab() {
  const { dept } = useStore();
  const { pathname } = useLocation();
  const browsing = pathname.startsWith('/category') || pathname.startsWith('/product');
  return {
    onFlowers: pathname === '/' || (browsing && dept === 'flowers'),
    onFruits: pathname.startsWith('/fruits') || (browsing && dept === 'fruits'),
    onPooja: pathname === '/pooja' || (browsing && dept === 'pooja'),
  };
}

export function BottomNav() {
  const { t, count } = useStore();
  const { user } = useSession();
  const { onFlowers, onFruits } = useDeptTab();
  return (
    <nav className="bottom-nav" aria-label="Main">
      <NavLink to="/" end className={() => (onFlowers ? 'active' : '')}><Icon name="flower" /><span>{t('flowers')}</span></NavLink>
      <NavLink to="/fruits" className={() => (onFruits ? 'active' : '')}><Icon name="fruit" /><span>{t('fruits')}</span></NavLink>
      <NavLink to="/orders"><Icon name="package" /><span>{t('orders')}</span></NavLink>
      <NavLink to="/cart" className="bn-cart"><Icon name="cart" /><span>{t('cart')}</span>{count > 0 && <b className="count-badge">{count}</b>}</NavLink>
      <NavLink to={user ? '/account' : '/login'}><Icon name="user" /><span>{t('account')}</span></NavLink>
    </nav>
  );
}

/** Links to the shop and rider apps (sign-up opens straight on the "register" tab), and a WhatsApp enquiry for a new town */
const appUrl = (envUrl, port, domain) => envUrl
  || (import.meta.env.DEV ? `${window.location.protocol}//${window.location.hostname}:${port}` : `https://${domain}`);
export const PARTNER = {
  shop: `${appUrl(import.meta.env.VITE_SHOP_APP_URL, 6102, 'shop.localphoolwala.com')}/?join=1`,
  rider: `${appUrl(import.meta.env.VITE_RIDER_APP_URL, 6103, 'partner.localphoolwala.com')}/?join=1`,
  town: (phone) => (phone ? `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent('Hello LocalPhoolwala, I would like to open LocalPhoolwala in my town.')}` : null),
};

export function Footer({ phone }) {
  const { t } = useStore();
  const tel = phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : null;
  return (
    <footer className="site-footer">
      <div className="container footer-links">
        <nav aria-label={t('ft_shop')}>
          <h3>{t('ft_shop')}</h3>
          <Link to="/">{t('flowers')}</Link>
          <Link to="/fruits">{t('fruits')}</Link>
          <Link to="/pooja">{t('pooja_tab')}</Link>
          <Link to="/shops">{t('ft_shops_near')}</Link>
          <Link to="/subscribe">{t('ft_daily_plan')}</Link>
          <Link to="/category/functions">{t('ft_events')}</Link>
        </nav>
        <nav aria-label={t('ft_help')}>
          <h3>{t('ft_help')}</h3>
          <Link to="/orders">{t('ft_track')}</Link>
          <Link to="/account">{t('account')}</Link>
          {tel && <a href={tel}>{t('footer_call')}</a>}
          {phone && <a href={`https://wa.me/${waNumber(phone)}`} target="_blank" rel="noreferrer">WhatsApp</a>}
        </nav>
        <nav aria-label={t('ft_partner')}>
          <h3>{t('ft_partner')}</h3>
          <a href={PARTNER.shop}>{t('grow_shop')}</a>
          <a href={PARTNER.rider}>{t('grow_rider')}</a>
          {PARTNER.town(phone) && <a href={PARTNER.town(phone)} target="_blank" rel="noreferrer">{t('grow_town')}</a>}
        </nav>
      </div>
      <div className="container footer-grid">
        <div className="footer-brand">
          <Logo size={40} />
          <div><strong>{STORE.name}</strong><p className="muted small">{STORE.tagline}</p></div>
        </div>
        <div className="footer-contact">
          <div className="footer-actions">
            {phone && (
              <a className="footer-btn footer-btn-call" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>
                <Icon name="phone" size={20} />
                <span><small>{t('footer_call')}</small><strong>{phone}</strong></span>
              </a>
            )}
            {phone && (
              <a className="footer-btn footer-btn-wa" href={`https://wa.me/${waNumber(phone)}`} target="_blank" rel="noreferrer">
                <WaGlyph size={22} />
                <span><small>{t('footer_chat')}</small><strong>WhatsApp</strong></span>
              </a>
            )}
          </div>
          <span className="footer-hours"><Icon name="clock" size={17} /> {t('open_247')}</span>
        </div>
        <div className="footer-app"><InstallButton className="btn btn-outline btn-sm" label={t('install_btn')} /></div>
      </div>
      <div className="container footer-credit">
        <span>© {new Date().getFullYear()} {STORE.name}</span>
        <span>
          {t('credit_by')} <a href="https://www.ggtech.info" target="_blank" rel="noopener">GGTech Software Solutions</a>
          <span className="credit-pitch"> · {t('credit_pitch')} <a href="https://www.ggtech.info" target="_blank" rel="noopener">ggtech.info</a></span>
        </span>
      </div>
    </footer>
  );
}

/** 98765 43210 / +91 98765 43210 → 919876543210 for wa.me */
const waNumber = (phone) => { const d = String(phone).replace(/\D/g, ''); return d.length === 10 ? `91${d}` : d; };

export function InstallButton({ className = 'btn btn-primary', label }) {
  const { canPrompt, iosSteps, install } = useInstall();
  const [sheet, setSheet] = useState(false);
  if (!canPrompt && !iosSteps) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => (canPrompt ? install() : setSheet(true))}><Icon name="download" size={18} /> {label}</button>
      {sheet && <IosInstallSheet onClose={() => setSheet(false)} />}
    </>
  );
}

export function InstallBanner() {
  const { t } = useStore();
  const { canPrompt, iosSteps, install } = useInstall();
  const [hidden, setHidden] = useState(installDismissed);
  const [sheet, setSheet] = useState(false);
  const { pathname } = useLocation();
  const busyPage = /^\/(product|cart|login|orders\/)/.test(pathname);
  if (hidden || (!canPrompt && !iosSteps) || busyPage) return null;
  const close = () => { dismissInstall(); setHidden(true); };
  const go = async () => {
    if (canPrompt) { if ((await install()) === 'accepted') setHidden(true); } else setSheet(true);
  };
  return (
    <>
      <div className="install-banner" role="region" aria-label={t('install_title')}>
        <img src="/icons/icon-192.png" alt="" width="44" height="44" className="install-icon" />
        <div className="install-text"><strong>{t('install_title')}</strong><span>{t('install_sub')}</span></div>
        <button type="button" className="btn btn-primary btn-sm" onClick={go}>{t('install_btn')}</button>
        <button type="button" className="install-close" onClick={close} aria-label={t('not_now')}><Icon name="close" size={18} /></button>
      </div>
      {sheet && <IosInstallSheet onClose={() => setSheet(false)} />}
    </>
  );
}

function IosInstallSheet({ onClose }) {
  const { t } = useStore();
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="ios-sheet-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden="true" />
        <div className="row-between">
          <h3 id="ios-sheet-title">{t('install_ios_title')}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <ol className="ios-steps">
          <li><span className="ios-step-icon"><Icon name="share" /></span>{t('install_ios_1')}</li>
          <li><span className="ios-step-icon"><Icon name="plusSquare" /></span>{t('install_ios_2')}</li>
          <li><span className="ios-step-icon"><Icon name="check" /></span>{t('install_ios_3')}</li>
        </ol>
        <button type="button" className="btn btn-primary btn-block" onClick={onClose}>OK</button>
      </div>
    </div>
  );
}

/** Floating WhatsApp + Call buttons (number from Head office → platform settings: support_phone) */
export function ContactFab({ phone }) {
  const { pathname } = useLocation();
  if (!phone) return null;
  const text = encodeURIComponent(`Namaste ${STORE.name}, I would like to order flowers / fruits.`);
  const lifted = /^\/(product|cart)(\/|$)/.test(pathname);
  return (
    <div className={`contact-fab ${lifted ? 'lifted' : ''}`}>
      <a className="fab fab-call" href={`tel:${phone.replace(/[^\d+]/g, '')}`} aria-label={`Call ${phone}`} title={`Call ${phone}`}>
        <Icon name="phone" size={21} stroke={2.2} />
      </a>
      <a className="fab fab-wa" href={`https://wa.me/${waNumber(phone)}?text=${text}`} target="_blank" rel="noreferrer" aria-label="Chat with us on WhatsApp" title="WhatsApp us">
        <WaGlyph size={30} />
        <span className="fab-ring" aria-hidden="true" />
      </a>
    </div>
  );
}

export function WaGlyph({ size = 22 }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" fill="currentColor">
      <path d="M16 3C8.8 3 3 8.7 3 15.8c0 2.5.7 4.9 2 7L3 29l6.4-2c2 1.1 4.3 1.7 6.6 1.7 7.2 0 13-5.7 13-12.8S23.2 3 16 3Zm0 23.4c-2.1 0-4.1-.6-5.9-1.7l-.4-.3-3.8 1.2 1.2-3.7-.3-.4a10.4 10.4 0 0 1-1.7-5.7C5.1 10 10 5.3 16 5.3S26.9 10 26.9 15.8 22 26.4 16 26.4Zm6-7.8c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7.1a8.9 8.9 0 0 1-4.4-3.8c-.3-.6.3-.5.9-1.7.1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4s-1.2 1.1-1.2 2.7 1.2 3.1 1.3 3.3c.2.2 2.3 3.5 5.6 4.9 2.1.9 2.9 1 4 .8.6-.1 1.9-.8 2.2-1.5.3-.7.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4Z" />
    </svg>
  );
}

/** "← Back" at the start of a page's breadcrumb: goes back in the browser history, or to `to` when the page was opened directly */
export function BackBtn({ to = '/' }) {
  const navigate = useNavigate();
  const { lang } = useStore();
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(to));
  return (
    <button type="button" className="crumb-back" onClick={back} aria-label="Back">
      <Icon name="arrow" size={16} stroke={2.4} /> {lang === 'te' ? 'వెనక్కి' : 'Back'}
    </button>
  );
}
