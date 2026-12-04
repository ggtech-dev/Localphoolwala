import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { useApp, cartKey } from './store.jsx';
import { inr, qtyText, unitName, fmtDateTime } from './format.js';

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
  return { ...state, reload };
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
          <span className="step-num">{i + 1 < current ? '✓' : i + 1}</span>
          <span className="step-label">{s}</span>
        </li>
      ))}
    </ol>
  );
}

export function QtyStepper({ value, min = 1, step = 1, max = 50, unit, onChange, size }) {
  const round = (v) => Math.round(v * 100) / 100;
  const dec = () => onChange(round(Math.max(min, value - step)));
  const inc = () => onChange(round(Math.min(max, value + step)));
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
  if (!src || failed) return <div className={`img-fallback ${className}`} aria-label={alt}>🌸</div>;
  return <img className={className} src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />;
}

export function AvailabilityBadge({ availability }) {
  if (!availability) return null;
  if (!availability.available) return <span className="badge badge-muted">{availability.reason || 'Unavailable'}</span>;
  if (availability.only_left) return <span className="badge badge-warn">Only {availability.only_left} left</span>;
  return null;
}

// ---------------------------------------------------------------------------
// Product card with quick add
// ---------------------------------------------------------------------------
export function ProductCard({ p }) {
  const { addToCart, notify, nameOf, t } = useApp();
  const navigate = useNavigate();
  const available = p.availability?.available;

  const quickAdd = (e) => {
    e.preventDefault();
    if (p.has_options) {
      navigate(`/p/${p.slug}`);
      return;
    }
    addToCart(toCartLine(p, p.min_qty, {}, [], p.price));
    notify(`${p.name} added to cart`);
  };

  return (
    <Link to={`/p/${p.slug}`} className={`card product-card ${available ? '' : 'is-unavailable'}`}>
      <div className="product-img-wrap">
        <ProductImage src={p.image_url} alt={p.name} className="product-img" />
        <div className="product-flags">
          {p.is_combo && <span className="badge badge-combo">{p.includes_fruits ? 'Flowers + Fruits' : 'Combo'}</span>}
          {p.lead_time_hours >= 12 && <span className="badge badge-info">Order {p.lead_time_hours}h ahead</span>}
        </div>
      </div>
      <div className="product-body">
        <h3 className="product-name">{nameOf(p)}</h3>
        {p.unit_label && <p className="product-unit">{p.unit_label}</p>}
        <div className="product-foot">
          <div className="price">
            <strong>{inr(p.price)}</strong>
            <span className="per">/ {unitName(p.unit)}</span>
            {p.compare_at_price && Number(p.compare_at_price) > Number(p.price) && <s className="mrp">{inr(p.compare_at_price)}</s>}
          </div>
          {available ? (
            <button className="btn btn-sm btn-primary" onClick={quickAdd} aria-label={`Add ${p.name}`}>
              {p.has_options ? 'Choose' : 'Add'}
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
export function Header() {
  const { config, t, lang, setLang, cartCount, customer, fruitsEnabled } = useApp();
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  const onFruits = location.pathname.startsWith('/fruits');

  const submit = (e) => {
    e.preventDefault();
    if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <header className="site-header">
      <div className="container header-row">
        <Link to="/" className="brand" aria-label="Home">
          <span className="brand-mark" aria-hidden="true">🌼</span>
          <span className="brand-name">{config?.store?.name || 'Poolu & Pandlu'}</span>
        </Link>
        <form className="search" onSubmit={submit} role="search">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_placeholder')} aria-label="Search products" />
          <button className="search-btn" aria-label="Search">🔍</button>
        </form>
        <div className="header-actions">
          <button className="btn btn-ghost btn-sm lang-btn" onClick={() => setLang(lang === 'en' ? 'te' : 'en')} aria-label="Change language">
            {t('language')}
          </button>
          {customer && <NotificationBell />}
          <Link to={customer ? '/account' : '/login'} className="icon-link hide-mobile" aria-label={t('account')}>
            👤 <span className="hide-tablet">{customer ? customer.name?.split(' ')[0] || t('account') : t('sign_in')}</span>
          </Link>
          <Link to="/cart" className="icon-link cart-link" aria-label={`${t('cart')}, ${cartCount} items`}>
            🛒<span className="hide-mobile"> {t('cart')}</span>
            {cartCount > 0 && <span className="cart-count">{cartCount}</span>}
          </Link>
        </div>
      </div>
      <nav className="container dept-tabs" aria-label="Shop departments">
        <NavLink to="/" end className={({ isActive }) => `dept-tab ${isActive || (!onFruits && location.pathname.startsWith('/flowers')) ? 'active' : ''}`}>
          🌸 {t('flowers')}
        </NavLink>
        {fruitsEnabled && (
          <NavLink to="/fruits" className={({ isActive }) => `dept-tab ${isActive ? 'active' : ''}`}>
            🍎 {t('fruits')}
          </NavLink>
        )}
        <NavLink to="/event-planner" className={({ isActive }) => `dept-tab dept-tab-soft ${isActive ? 'active' : ''}`}>
          📋 <span className="hide-mobile">Events &amp; bulk</span><span className="show-mobile">Events</span>
        </NavLink>
      </nav>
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
      <button className="icon-link" onClick={toggle} aria-label={`Notifications, ${data.unread} unread`} aria-expanded={open}>
        🔔{data.unread > 0 && <span className="cart-count">{data.unread}</span>}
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
  const { t, cartCount, customer } = useApp();
  return (
    <nav className="bottom-nav" aria-label="Main">
      <NavLink to="/" end>🏠<span>{t('home')}</span></NavLink>
      <NavLink to="/flowers">🌸<span>{t('flowers')}</span></NavLink>
      <NavLink to="/orders">📦<span>{t('orders')}</span></NavLink>
      <NavLink to="/cart" className="bn-cart">🛒<span>{t('cart')}</span>{cartCount > 0 && <b className="cart-count">{cartCount}</b>}</NavLink>
      <NavLink to={customer ? '/account' : '/login'}>👤<span>{t('account')}</span></NavLink>
    </nav>
  );
}

export function Footer() {
  const { config } = useApp();
  const s = config?.store;
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div>
          <strong>{s?.name}</strong>
          <p className="muted small">{s?.tagline}</p>
        </div>
        <div className="small">
          <p>📞 <a href={`tel:${s?.support_phone?.replace(/\s/g, '')}`}>{s?.support_phone}</a></p>
          {s?.support_whatsapp && <p>💬 <a href={`https://wa.me/${s.support_whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">WhatsApp</a></p>}
          <p className="muted">Open {config?.hours?.open_time}–{config?.hours?.close_time} IST · Prices in INR</p>
        </div>
      </div>
    </footer>
  );
}

// ---------------------------------------------------------------------------
// Phone OTP sign-in (used on the login page and inline at checkout)
// ---------------------------------------------------------------------------
export function OtpLogin({ onDone, compact }) {
  const { signIn, notify } = useApp();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const request = async (e) => {
    e?.preventDefault();
    setError(null);
    if (!/^[6-9]\d{9}$/.test(phone)) return setError('Enter your 10-digit mobile number');
    setBusy(true);
    try {
      setSent(await api('/auth/otp/request', { method: 'POST', body: { phone } }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api('/auth/otp/verify', { method: 'POST', body: { phone, code, name } });
      await signIn(res.token, res.customer);
      notify('Signed in');
      onDone?.(res.customer);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={compact ? '' : 'card pad'}>
      {!sent ? (
        <form onSubmit={request} className="stack">
          <label className="field">
            <span>Mobile number</span>
            <div className="phone-input">
              <span>+91</span>
              <input inputMode="numeric" autoComplete="tel-national" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} placeholder="98765 43210" required />
            </div>
          </label>
          <label className="field">
            <span>Your name <em className="muted">(optional)</em></span>
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} />
          </label>
          {error && <ErrorBox message={error} />}
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Sending…' : 'Send OTP'}</button>
          <p className="muted small">We only ask for your number to confirm orders and send delivery updates.</p>
        </form>
      ) : (
        <form onSubmit={verify} className="stack">
          <p>Enter the 6-digit code sent to <strong>+91 {phone}</strong> <button type="button" className="link" onClick={() => setSent(null)}>Change</button></p>
          {sent.dev_code && <div className="alert alert-info small">Test mode (no SMS set up): your code is <strong>{sent.dev_code}</strong></div>}
          <input className="otp-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="OTP code" autoFocus required />
          {error && <ErrorBox message={error} />}
          <button className="btn btn-primary btn-block" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Verify & continue'}</button>
          <button type="button" className="link small" onClick={request} disabled={busy}>Resend code</button>
        </form>
      )}
    </div>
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
