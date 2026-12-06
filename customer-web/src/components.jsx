import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { useApp, cartKey } from './store.jsx';
import { inr, qtyText, unitName, fmtDateTime } from './format.js';
import { Icon, Logo } from './icons.jsx';
import { useInstall, installDismissed, dismissInstall } from './pwa.js';

// ---------------------------------------------------------------------------
// Data hook
// ---------------------------------------------------------------------------
export function useFetch(path, deps = []) {
  const [state, setState] = useState({ data: null, loading: Boolean(path), error: null });
  const reload = useCallback(() => {
    if (!path) return undefined;
    const ctrl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    api(path, { signal: ctrl.signal })
      .then((data) => setState({ data, loading: false, error: null }))
      .catch((e) => e.name !== 'AbortError' && setState({ data: null, loading: false, error: e.message }));
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(reload, [reload]);
  const setData = useCallback((d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })), []);
  return { ...state, reload, setData };
}

// ---------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------
export const Spinner = ({ label = 'Loading…' }) => (
  <div className="spinner-wrap" role="status">
    <span className="spinner" aria-hidden="true" />
    <span>{label}</span>
  </div>
);

export const ErrorBox = ({ message, onRetry }) => (
  <div className="alert alert-error" role="alert">
    <span>{message}</span>
    {onRetry && <button className="btn btn-sm btn-ghost" onClick={onRetry}>Try again</button>}
  </div>
);

export const Empty = ({ icon = '🌸', title, children }) => (
  <div className="empty">
    <div className="empty-icon" aria-hidden="true">{icon}</div>
    <h3>{title}</h3>
    {children}
  </div>
);

export function Toast() {
  const { toast } = useApp();
  if (!toast) return null;
  return (
    <div key={toast.id} className={`toast toast-${toast.kind}`} role="status" aria-live="polite">
      {toast.message}
    </div>
  );
}

export function Steps({ current }) {
  const { t } = useApp();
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

/**
 * Next quantity for the − / + buttons. Weights (kg) move in friendly jumps:
 * 50 g steps up to 1 kg, 250 g steps up to 5 kg, 1 kg steps above — always a multiple of the product's own step.
 */
export function stepQty(value, dir, { min = 1, step = 1, max = 50, unit }) {
  const round = (v) => Math.round(v * 100) / 100;
  let jump = Number(step);
  if (unit === 'kg') {
    const at = dir > 0 ? value : value - 0.001; // going down from exactly 1 kg uses the smaller jump
    const friendly = at < 1 ? 0.05 : at < 5 ? 0.25 : 1;
    jump = Math.max(Number(step), Math.ceil(friendly / step - 1e-9) * step);
  }
  const next = round(value + dir * jump);
  // Snap to the product's step grid (from min) and keep within limits
  const snapped = round(Number(min) + Math.round((next - min) / step) * step);
  return Math.min(Number(max), Math.max(Number(min), snapped));
}

const WEIGHT_CHOICES = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 2, 3, 5];

/**
 * Weight buttons for products sold by kg: 50 g … 1 kg, then 2, 3, 5 kg, each with its price, plus − / + for any other weight.
 * `priced` = weight_choices from the API (prices calculated by PostgreSQL fn_weight_choices). Without it
 * (e.g. a product with options) the button prices are an estimate; the cart is always re-priced by the server.
 */
export function WeightPicker({ value, min, step, max, unitPrice, priced, onChange }) {
  const lo = Number(min);
  const st = Number(step);
  const hi = Number(max);
  const valid = (w) => w >= lo - 1e-9 && w <= hi + 1e-9 && Math.abs((w - lo) / st - Math.round((w - lo) / st)) < 1e-6;
  const choices = priced?.length
    ? priced
    : WEIGHT_CHOICES.filter(valid).map((w) => ({ qty: w, label: qtyText(w, 'kg'), amount: Math.round(unitPrice * w * 100) / 100 }));
  const small = choices.filter((c) => c.qty < 1);
  const big = choices.filter((c) => c.qty >= 1);
  const chip = (c) => (
    <button key={c.qty} type="button" className={`weight-chip ${Math.abs(value - c.qty) < 1e-9 ? 'on' : ''}`} aria-pressed={Math.abs(value - c.qty) < 1e-9} onClick={() => onChange(c.qty)}>
      <strong>{c.label}</strong>
      <small>{inr(c.amount)}</small>
    </button>
  );
  const per50 = lo < 0.5 ? choices.find((c) => Math.abs(c.qty - lo) < 1e-9) : null;
  return (
    <div className="weight-picker">
      <div className="weight-head">
        <span className="weight-title">Choose weight</span>
        <span className="muted small">{per50 ? `${inr(per50.amount)} per ${per50.label} · ` : ''}{inr(unitPrice)} per kg</span>
      </div>
      {small.length > 0 && <div className="weight-grid" role="group" aria-label="Up to 1 kg">{small.map(chip)}</div>}
      {big.length > 0 && (
        <>
          <div className="weight-sub">1 kg and above</div>
          <div className="weight-grid" role="group" aria-label="1 kg and above">{big.map(chip)}</div>
        </>
      )}
      <div className="weight-custom">
        <span className="muted small">Other weight</span>
        <QtyStepper value={value} min={lo} step={st} max={hi} unit="kg" onChange={onChange} />
      </div>
    </div>
  );
}

export function QtyStepper({ value, min = 1, step = 1, max = 50, unit, onChange, size }) {
  const dec = () => onChange(stepQty(value, -1, { min, step, max, unit }));
  const inc = () => onChange(stepQty(value, 1, { min, step, max, unit }));
  return (
    <div className={`qty ${size === 'sm' ? 'qty-sm' : ''}`}>
      <button type="button" onClick={dec} disabled={value <= min} aria-label="Decrease quantity">−</button>
      <span className="qty-value" aria-live="polite">{qtyText(value, unit)}</span>
      <button type="button" onClick={inc} disabled={value >= max} aria-label="Increase quantity">+</button>
    </div>
  );
}

export function ProductImage({ src, alt, className = '' }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <div className={`img-fallback ${className}`} role="img" aria-label={alt}><Icon name="flower" size={40} stroke={1.4} /></div>;
  return <img className={className} src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}

export function AvailabilityBadge({ availability }) {
  if (!availability) return null;
  if (!availability.available) return <span className={`badge ${availability.price_pending ? 'badge-soon' : 'badge-muted'}`}>{availability.reason || 'Unavailable'}</span>;
  if (availability.only_left) return <span className="badge badge-warn">Only {availability.only_left} left</span>;
  return null;
}

// ---------------------------------------------------------------------------
// Product card with quick add
// ---------------------------------------------------------------------------
export function ProductCard({ p }) {
  const { addToCart, notify, nameOf, t, lang } = useApp();
  const altName = lang === 'te' ? p.name : p.name_te; // the other language, shown small
  const navigate = useNavigate();
  const available = p.availability?.available;
  const byWeight = p.unit === 'kg';

  const quickAdd = (e) => {
    e.preventDefault();
    if (p.has_options || byWeight) { // choose options / weight on the product page
      navigate(`/p/${p.slug}`);
      return;
    }
    addToCart(toCartLine(p, p.min_qty, {}, [], p.price));
    notify(`${p.name} added to cart`);
  };

  return (
    <Link to={`/p/${p.slug}`} className={`card product-card ${available || p.availability?.price_pending ? '' : 'is-unavailable'}`}>
      <div className="product-img-wrap">
        <ProductImage src={p.image_url} alt={p.name} className="product-img" />
        <div className="product-flags">
          {p.is_combo && <span className="badge badge-combo">{p.includes_fruits ? 'Flowers + Fruits' : 'Combo'}</span>}
          {p.lead_time_hours >= 12 && <span className="badge badge-info">Order {p.lead_time_hours}h ahead</span>}
        </div>
      </div>
      <div className="product-body">
        <h3 className="product-name">{nameOf(p)}</h3>
        {altName && altName !== nameOf(p) && <p className="product-alt" lang={lang === 'te' ? 'en' : 'te'}>{altName}</p>}
        {p.unit_label && <p className="product-unit">{p.unit_label}</p>}
        <div className="product-foot">
          {p.availability?.price_pending ? <div className="price" /> : (
          <div className="price">
            {/* Loose flowers: "₹40 / 50 g" (display price from PostgreSQL), else "₹120 / garland" */}
            <strong>{inr(p.display_per ? p.display_price : p.price)}</strong>
            <span className="per">/ {p.display_per || unitName(p.unit)}</span>
            {p.compare_at_price && Number(p.compare_at_price) > Number(p.price) && <s className="mrp">{inr(p.compare_at_price)}</s>}
          </div>
          )}
          {available ? (
            <button className="btn btn-sm btn-primary" onClick={quickAdd} aria-label={`Add ${p.name}`}>
              {p.has_options || byWeight ? 'Choose' : <><Icon name="plus" size={16} stroke={2.4} /> Add</>}
            </button>
          ) : (
            <AvailabilityBadge availability={p.availability} />
          )}
        </div>
        {available && p.availability.only_left ? <AvailabilityBadge availability={p.availability} /> : null}
      </div>
      {!available && <span className="sr-only">{t('sold_out')}</span>}
    </Link>
  );
}

export function toCartLine(p, quantity, options, optionLabels, unitPrice) {
  return {
    key: cartKey(p.id, options),
    product_id: p.id,
    slug: p.slug,
    name: p.name,
    name_te: p.name_te,
    image_url: p.image_url,
    department: p.department,
    unit: p.unit,
    unit_label: p.unit_label,
    unit_price: unitPrice,
    quantity,
    options,
    option_labels: optionLabels,
    min_qty: p.min_qty,
    qty_step: p.qty_step,
    max_qty: p.max_qty,
  };
}

/** Convert a server-priced line (reorder / quote) into a cart item */
export function pricedLineToCartItem(l) {
  return {
    product_id: l.product_id, slug: l.slug, name: l.name, name_te: l.name_te, image_url: l.image_url, department: l.department,
    unit: l.unit, unit_label: l.unit_label, unit_price: l.unit_price, quantity: l.quantity,
    options: Object.fromEntries(l.options.map((x) => [x.group, x.option_id])), option_labels: l.options.map((x) => x.name),
    min_qty: l.min_qty, qty_step: l.qty_step, max_qty: l.max_qty,
  };
}

/** Hook: re-add a past order's available items to the cart */
export function useReorder() {
  const { addToCart, notify } = useApp();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(null);
  const reorder = async (orderId) => {
    setBusy(orderId);
    try {
      const r = await api(`/me/orders/${orderId}/reorder`);
      const ok = r.lines.filter((l) => l.available);
      ok.forEach((l) => addToCart(pricedLineToCartItem(l)));
      if (!ok.length) notify('These items are not available today', 'warn');
      else {
        notify(ok.length === r.lines.length ? 'Items added to your cart' : `${ok.length} of ${r.lines.length} items are available today`, ok.length === r.lines.length ? 'ok' : 'warn');
        navigate('/cart');
      }
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };
  return { reorder, busy };
}

export function ProductGrid({ products, empty }) {
  if (!products?.length) return empty || <Empty title="Nothing here yet">Please check back soon.</Empty>;
  return (
    <div className="grid products-grid">
      {products.map((p) => <ProductCard key={p.id} p={p} />)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header with Flowers | Fruits tabs, search, language, notifications, cart
// ---------------------------------------------------------------------------
/** A row of cards that scrolls sideways. Computers: whole cards only, with ‹ › buttons that move one page.
 *  Phones: swipe (the next card peeks in as a hint). */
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
  const move = (dir) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * (el.clientWidth + 14), behavior: 'smooth' });
  };
  return (
    <div className="scroller-wrap">
      <div className="scroller" ref={ref}>{children}</div>
      {!edge.start && <button type="button" className="scroller-btn prev" aria-label="Previous" onClick={() => move(-1)}><Icon name="chevron" size={22} /></button>}
      {!edge.end && <button type="button" className="scroller-btn next" aria-label="More" onClick={() => move(1)}><Icon name="chevron" size={22} /></button>}
    </div>
  );
}

/** Scrolling strip at the very top: the shop notice (Admin → Settings) and the first-order free delivery offer. */
function OfferStrip() {
  const { config, customer, t } = useApp();
  const notice = (config?.store?.notice || '').trim();
  const offer = config?.offers?.first_order_free_delivery && !(customer && customer.first_order_free === false); // once per mobile number
  if (!notice && !offer) return null;
  const items = [...(notice ? [notice] : []), ...(offer ? [t('offer_1')] : []), t('offer_3')];
  const run = items.map((x, i) => <span key={i} className={`offer-item${notice && i === 0 ? ' offer-notice' : ''}`}>{x}</span>);
  return (
    <div className="offer-strip" role="note" aria-label={items.join('. ')}>
      <div className="offer-track" aria-hidden="true">{run}{run}{run}{run}</div>
    </div>
  );
}

export function Header() {
  const { config, t, lang, setLang, cartCount, customer, setCustomer, fruitsEnabled } = useApp();
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  const lastMe = useRef(Date.now());
  useEffect(() => {
    if (!customer || Date.now() - lastMe.current < 60000) return;
    lastMe.current = Date.now();
    api('/me').then(setCustomer).catch(() => {});
  }, [location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const onFruits = location.pathname.startsWith('/fruits');
  const onFlowers = location.pathname === '/' || location.pathname.startsWith('/flowers');

  const submit = (e) => {
    e.preventDefault();
    if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <header className="site-header">
      <OfferStrip />
      <div className="container header-row">
        <Link to="/" className="brand" aria-label="Home">
          <Logo size={36} />
          <span className="brand-text">
            <span className="brand-name">{config?.store?.name || 'LocalPhoolwala'}</span>
            <span className="brand-sub"><Icon name="pin" size={12} stroke={2.2} /> Siddipet · Flowers &amp; Fruits</span>
          </span>
        </Link>
        <form className="search" onSubmit={submit} role="search">
          <Icon name="search" size={18} className="search-icon" />
          <input type="search" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_placeholder')} aria-label="Search products" />
        </form>
        <div className="header-actions">
          <button className="pill-btn lang-btn" onClick={() => setLang(lang === 'en' ? 'te' : 'en')} aria-label="Change language">
            <Icon name="globe" size={17} /> <span>{t('language')}</span>
          </button>
          {customer && <NotificationBell />}
          <Link to="/orders" className="icon-btn hide-mobile track-link" aria-label={`${t('track_order')}${customer?.active_orders ? `, ${customer.active_orders} on the way` : ''}`}>
            <Icon name="package" />
            <span className="hide-tablet icon-btn-label">{t('track_order')}</span>
            {customer?.active_orders > 0 && <span className="count-badge track-badge">{customer.active_orders}</span>}
          </Link>
          <Link to={customer ? '/account' : '/login'} className="icon-btn hide-mobile" aria-label={t('account')}>
            <Icon name="user" />
            <span className="hide-tablet icon-btn-label">{customer ? customer.name?.split(' ')[0] || t('account') : t('sign_in')}</span>
          </Link>
          <Link to="/cart" className="icon-btn cart-link" aria-label={`${t('cart')}, ${cartCount} items`}>
            <Icon name="cart" />
            <span className="hide-mobile icon-btn-label">{t('cart')}</span>
            {cartCount > 0 && <span className="count-badge">{cartCount}</span>}
          </Link>
        </div>
      </div>
      <div className="container">
        <nav className="dept-tabs" aria-label="Shop departments">
          <NavLink to="/" end className={() => `dept-tab ${onFlowers ? 'active' : ''}`}>
            <Icon name="flower" size={19} /> {t('flowers')}
          </NavLink>
          {fruitsEnabled && (
            <NavLink to="/fruits" className={() => `dept-tab dept-tab-fruits ${onFruits ? 'active' : ''}`}>
              <Icon name="fruit" size={19} /> {t('fruits')}
            </NavLink>
          )}
          <NavLink to="/event-planner" className={({ isActive }) => `dept-tab dept-tab-events ${isActive ? 'active' : ''}`}>
            <Icon name="calendar" size={18} /> <span className="hide-mobile">{t('events_tab_long')}</span><span className="show-mobile">{t('events_tab')}</span>
          </NavLink>
        </nav>
      </div>
      <div className="toran" aria-hidden="true" />
    </header>
  );
}

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ unread: 0, items: [] });
  const ref = useRef(null);
  const load = useCallback(() => api('/me/notifications').then(setData).catch(() => {}), []);
  useEffect(() => {
    load();
    const iv = setInterval(load, 60000);
    return () => clearInterval(iv);
  }, [load]);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);
  const toggle = () => {
    setOpen(!open);
    if (!open && data.unread) api('/me/notifications/read', { method: 'POST' }).then(() => setData((d) => ({ ...d, unread: 0 })));
  };
  return (
    <div className="bell" ref={ref}>
      <button className="icon-btn" onClick={toggle} aria-label={`Notifications, ${data.unread} unread`} aria-expanded={open}>
        <Icon name="bell" />
        {data.unread > 0 && <span className="count-badge">{data.unread}</span>}
      </button>
      {open && (
        <div className="dropdown" role="menu">
          <h4>Updates</h4>
          {!data.items.length && <p className="muted small">No updates yet.</p>}
          {data.items.slice(0, 8).map((n) => (
            <Link key={n.id} to={n.order_id ? `/orders/${n.order_id}` : '/account'} className={`notif ${n.read_at ? '' : 'unread'}`} onClick={() => setOpen(false)}>
              <strong>{n.title}</strong>
              {n.body && <span>{n.body}</span>}
              <time>{fmtDateTime(n.created_at)}</time>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function BottomNav() {
  const { t, cartCount, customer, fruitsEnabled } = useApp();
  const { pathname } = useLocation();
  const flowersActive = pathname === '/' || pathname.startsWith('/flowers');
  return (
    <nav className="bottom-nav" aria-label="Main">
      <NavLink to="/" end className={() => (flowersActive ? 'active' : '')}>
        <Icon name={fruitsEnabled ? 'flower' : 'home'} /><span>{fruitsEnabled ? t('flowers') : t('home')}</span>
      </NavLink>
      {fruitsEnabled
        ? <NavLink to="/fruits"><Icon name="fruit" /><span>{t('fruits')}</span></NavLink>
        : <NavLink to="/flowers" end><Icon name="flower" /><span>{t('flowers')}</span></NavLink>}
      <NavLink to="/orders"><Icon name="package" /><span>{t('orders')}</span>{customer?.active_orders > 0 && <span className="count-badge track-badge">{customer.active_orders}</span>}</NavLink>
      <NavLink to="/cart" className="bn-cart">
        <Icon name="cart" /><span>{t('cart')}</span>
        {cartCount > 0 && <b className="count-badge">{cartCount}</b>}
      </NavLink>
      <NavLink to={customer ? '/account' : '/login'}><Icon name="user" /><span>{t('account')}</span></NavLink>
    </nav>
  );
}

export function Footer() {
  const { config, t } = useApp();
  const s = config?.store;
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div className="footer-brand">
          <Logo size={40} />
          <div>
            <strong>{s?.name}</strong>
            <p className="muted small">{s?.tagline}</p>
          </div>
        </div>
        <div className="footer-contact">
          <div className="footer-actions">
            {s?.support_phone && (
              <a className="footer-btn footer-btn-call" href={`tel:${s.support_phone.replace(/\s/g, '')}`}>
                <Icon name="phone" size={20} />
                <span><small>{t('footer_call')}</small><strong>{s.support_phone}</strong></span>
              </a>
            )}
            {s?.support_whatsapp && (
              <a className="footer-btn footer-btn-wa" href={`https://wa.me/${s.support_whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">
                <WaGlyph size={22} />
                <span><small>{t('footer_chat')}</small><strong>WhatsApp</strong></span>
              </a>
            )}
          </div>
          <span className="footer-hours"><Icon name="clock" size={17} /> {t('open_247')}</span>
        </div>
        <div className="footer-app">
          <InstallButton className="btn btn-outline btn-sm" label={t('install_btn')} />
        </div>
      </div>
      <div className="container footer-credit">
        <span>© {new Date().getFullYear()} {s?.name}</span>
        <span>
          {t('credit_by')} <a href="https://www.ggtech.info" target="_blank" rel="noopener">GGTech Software Solutions</a>
          <span className="credit-pitch"> · {t('credit_pitch')} <a href="https://www.ggtech.info" target="_blank" rel="noopener">ggtech.info</a></span>
        </span>
      </div>
    </footer>
  );
}

// ---------------------------------------------------------------------------
// Install the app (PWA): bottom banner + iPhone steps sheet + reusable button
// ---------------------------------------------------------------------------
export function InstallButton({ className = 'btn btn-primary', label }) {
  const { canPrompt, iosSteps, install } = useInstall();
  const [sheet, setSheet] = useState(false);
  if (!canPrompt && !iosSteps) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => (canPrompt ? install() : setSheet(true))}>
        <Icon name="download" size={18} /> {label}
      </button>
      {sheet && <IosInstallSheet onClose={() => setSheet(false)} />}
    </>
  );
}

export function InstallBanner() {
  const { t } = useApp();
  const { canPrompt, iosSteps, install } = useInstall();
  const [hidden, setHidden] = useState(installDismissed);
  const [sheet, setSheet] = useState(false);
  const { pathname } = useLocation();
  // Not on product / cart / checkout pages: they have their own bottom buy bar and need a calm screen
  const busyPage = /^\/(p|cart|checkout|login)(\/|$)/.test(pathname);
  if (hidden || (!canPrompt && !iosSteps) || busyPage) return null;

  const close = () => { dismissInstall(); setHidden(true); };
  const go = async () => {
    if (canPrompt) {
      const outcome = await install();
      if (outcome === 'accepted') setHidden(true);
    } else setSheet(true);
  };
  return (
    <>
      <div className="install-banner" role="region" aria-label={t('install_title')}>
        <img src="/icons/icon-192.png" alt="" width="44" height="44" className="install-icon" />
        <div className="install-text">
          <strong>{t('install_title')}</strong>
          <span>{t('install_sub')}</span>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={go}>{t('install_btn')}</button>
        <button type="button" className="install-close" onClick={close} aria-label={t('not_now')}><Icon name="close" size={18} /></button>
      </div>
      {sheet && <IosInstallSheet onClose={() => setSheet(false)} />}
    </>
  );
}

function IosInstallSheet({ onClose }) {
  const { t } = useApp();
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

// ---------------------------------------------------------------------------
// Sign in / create account / forgot password (login page and inline at checkout)
//   Sign in:        mobile + password
//   New customer:   name + mobile + date of birth + password
//   Forgot:         mobile + date of birth → new password
// ---------------------------------------------------------------------------
function PasswordInput({ value, onChange, autoComplete, label = 'Password', hint }) {
  const [show, setShow] = useState(false);
  return (
    <label className="field">
      <span>{label}</span>
      <div className="password-input">
        <input type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} minLength={6} maxLength={72} required />
        <button type="button" className="pw-toggle" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'Hide' : 'Show'}</button>
      </div>
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

function PhoneInput({ value, onChange }) {
  return (
    <label className="field">
      <span>Mobile number</span>
      <div className="phone-input">
        <span>+91</span>
        <input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} placeholder="98765 43210" required />
      </div>
    </label>
  );
}

export function SignInForm({ onDone, compact, initialMode = 'login' }) {
  const { signIn, notify, config } = useApp();
  const [mode, setMode] = useState(initialMode); // login | register | forgot
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [dob, setDob] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const today = config?.today;

  const switchTo = (m) => { setMode(m); setError(null); setPassword(''); };

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!/^[6-9]\d{9}$/.test(phone)) return setError('Enter your 10-digit mobile number');
    if ((mode === 'register' || mode === 'forgot') && !dob) return setError('Enter your date of birth');
    if (password.length < 6) return setError('Password must be at least 6 characters');
    setBusy(true);
    try {
      const res = mode === 'login'
        ? await api('/auth/login', { method: 'POST', body: { phone, password } })
        : mode === 'register'
          ? await api('/auth/register', { method: 'POST', body: { phone, name, date_of_birth: dob, password } })
          : await api('/auth/password/reset', { method: 'POST', body: { phone, date_of_birth: dob, new_password: password } });
      await signIn(res.token, res.customer);
      notify(mode === 'forgot' ? 'Password changed. You are signed in.' : mode === 'register' ? 'Welcome! Your account is ready.' : 'Signed in');
      onDone?.(res.customer);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={compact ? 'signin' : 'card pad signin'}>
      {mode !== 'forgot' && (
        <div className="seg seg-full" role="tablist" aria-label="Sign in or create account">
          <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'on' : ''} onClick={() => switchTo('login')}>Sign in</button>
          <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'on' : ''} onClick={() => switchTo('register')}>New customer</button>
        </div>
      )}
      {mode === 'forgot' && (
        <div className="forgot-head">
          <strong>Reset your password</strong>
          <p className="muted small">Enter your mobile number and the date of birth you gave when you registered, then choose a new password.</p>
        </div>
      )}

      <form onSubmit={submit} className="stack" noValidate>
        {mode === 'register' && (
          <label className="field">
            <span>Your name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} required />
          </label>
        )}
        <PhoneInput value={phone} onChange={setPhone} />
        {(mode === 'register' || mode === 'forgot') && (
          <label className="field">
            <span>Date of birth</span>
            <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} min="1900-01-01" max={today} autoComplete="bday" required />
            {mode === 'register' && <small className="muted">Used only to reset your password if you forget it.</small>}
          </label>
        )}
        <PasswordInput
          value={password}
          onChange={setPassword}
          label={mode === 'forgot' ? 'New password' : 'Password'}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          hint={mode === 'login' ? null : 'At least 6 characters'}
        />
        {error && <ErrorBox message={error} />}
        <button className="btn btn-primary btn-block btn-lg" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Change password & sign in'}
        </button>
        {mode === 'login' && <button type="button" className="link small center" onClick={() => switchTo('forgot')}>Forgot password?</button>}
        {mode === 'forgot' && <button type="button" className="link small center" onClick={() => switchTo('login')}>← Back to sign in</button>}
      </form>
    </div>
  );
}

/** Change password while signed in (Account page) */
export function ChangePassword() {
  const { signIn, notify } = useApp();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api('/me/password', { method: 'POST', body: { current_password: current, new_password: next } });
      await signIn(res.token, res.customer);
      setCurrent(''); setNext('');
      notify('Password changed. Other devices are signed out.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="stack" onSubmit={submit}>
      <PasswordInput label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" />
      <PasswordInput label="New password" value={next} onChange={setNext} autoComplete="new-password" hint="At least 6 characters" />
      {error && <ErrorBox message={error} />}
      <button className="btn btn-outline" disabled={busy || !current || next.length < 6}>{busy ? 'Saving…' : 'Change password'}</button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Error boundary: show a friendly message instead of a blank page
// ---------------------------------------------------------------------------
import { Component } from 'react';
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error('UI error', error, info?.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 32, textAlign: 'center' }}>
        <h2>Something went wrong on this page.</h2>
        <p style={{ color: '#666' }}>{String(this.state.error.message || this.state.error)}</p>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}

/** "Get the app" card for the Account page (hidden when already installed or the browser cannot install) */
export function AppCard() {
  const { t } = useApp();
  const { canPrompt, iosSteps } = useInstall();
  if (!canPrompt && !iosSteps) return null;
  return (
    <section className="card pad app-card">
      <img src="/icons/icon-192.png" alt="" width="56" height="56" />
      <div>
        <strong>{t('install_title')}</strong>
        <p className="muted small">{t('install_sub')}</p>
      </div>
      <InstallButton className="btn btn-primary btn-sm" label={t('install_btn')} />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Floating WhatsApp + Call buttons (shop number from Settings → store.support_whatsapp / support_phone)
// ---------------------------------------------------------------------------
export function ContactFab() {
  const { config } = useApp();
  const { pathname } = useLocation();
  const s = config?.store;
  if (!s?.support_whatsapp && !s?.support_phone) return null;
  const wa = s.support_whatsapp?.replace(/\D/g, '');
  const tel = s.support_phone?.replace(/[^\d+]/g, '');
  const text = encodeURIComponent(`Namaste ${s.name || ''}, I would like to order flowers.`);
  // Product / cart / checkout pages have a bottom buy bar on phones: sit above it
  const lifted = /^\/(p|cart|checkout)(\/|$)/.test(pathname);
  return (
    <div className={`contact-fab ${lifted ? 'lifted' : ''}`}>
      {tel && (
        <a className="fab fab-call" href={`tel:${tel}`} aria-label={`Call the shop ${s.support_phone}`} title={`Call ${s.support_phone}`}>
          <Icon name="phone" size={21} stroke={2.2} />
        </a>
      )}
      {wa && (
        <a className="fab fab-wa" href={`https://wa.me/${wa}?text=${text}`} target="_blank" rel="noreferrer" aria-label="Chat with the shop on WhatsApp" title="WhatsApp us">
          <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true" fill="currentColor">
            <path d="M16 3C8.8 3 3 8.7 3 15.8c0 2.5.7 4.9 2 7L3 29l6.4-2c2 1.1 4.3 1.7 6.6 1.7 7.2 0 13-5.7 13-12.8S23.2 3 16 3Zm0 23.4c-2.1 0-4.1-.6-5.9-1.7l-.4-.3-3.8 1.2 1.2-3.7-.3-.4a10.4 10.4 0 0 1-1.7-5.7C5.1 10 10 5.3 16 5.3S26.9 10 26.9 15.8 22 26.4 16 26.4Zm6-7.8c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7.1a8.9 8.9 0 0 1-4.4-3.8c-.3-.6.3-.5.9-1.7.1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4s-1.2 1.1-1.2 2.7 1.2 3.1 1.3 3.3c.2.2 2.3 3.5 5.6 4.9 2.1.9 2.9 1 4 .8.6-.1 1.9-.8 2.2-1.5.3-.7.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4Z" />
          </svg>
          <span className="fab-ring" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

/** Category picture (admin / import:icons) with the emoji as fallback */
export function CatIcon({ c, size = 40 }) {
  const [failed, setFailed] = useState(false);
  if (c.image_url && !failed) {
    return <img className="cat-img" src={c.image_url} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
  }
  return c.icon || null;
}

/** The "Send a gift" tile icon: picture when uploaded, else the gift line icon */
export function GiftIcon({ size = 40 }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Icon name="gift" size={26} />;
  return <img className="cat-img" src="/uploads/categories/send-a-gift.webp" alt="" width={size} height={size} decoding="async" onError={() => setFailed(true)} />;
}

// "‹ Back" on every page except the home page. Goes to the previous page; if the customer opened this page
// directly (shared link, notification), goes to the sensible parent page instead.
const BACK_PARENT = [
  [/^\/p\//, '/flowers'],
  [/^\/flowers\/.+/, '/'],
  [/^\/orders\/.+/, '/orders'],
  [/^\/price-requests\//, '/orders'],
  [/^\/pooja\//, '/event-planner'],
  [/^\/checkout/, '/cart'],
];
export function BackBar() {
  const { t } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  if (location.pathname === '/') return null;
  const goBack = () => {
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else navigate((BACK_PARENT.find(([re]) => re.test(location.pathname)) || [null, '/'])[1], { replace: true });
  };
  return (
    <div className="container back-bar">
      <button type="button" className="back-btn" onClick={goBack} aria-label={t('back')}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        <span>{t('back')}</span>
      </button>
    </div>
  );
}

/** WhatsApp logo (same as the floating button) */
export function WaGlyph({ size = 22 }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" fill="currentColor">
      <path d="M16 3C8.8 3 3 8.7 3 15.8c0 2.5.7 4.9 2 7L3 29l6.4-2c2 1.1 4.3 1.7 6.6 1.7 7.2 0 13-5.7 13-12.8S23.2 3 16 3Zm0 23.4c-2.1 0-4.1-.6-5.9-1.7l-.4-.3-3.8 1.2 1.2-3.7-.3-.4a10.4 10.4 0 0 1-1.7-5.7C5.1 10 10 5.3 16 5.3S26.9 10 26.9 15.8 22 26.4 16 26.4Zm6-7.8c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7.1a8.9 8.9 0 0 1-4.4-3.8c-.3-.6.3-.5.9-1.7.1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4s-1.2 1.1-1.2 2.7 1.2 3.1 1.3 3.3c.2.2 2.3 3.5 5.6 4.9 2.1.9 2.9 1 4 .8.6-.1 1.9-.8 2.2-1.5.3-.7.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4Z" />
    </svg>
  );
}
