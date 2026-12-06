import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, NavLink, Navigate, Link, useNavigate, useLocation } from 'react-router-dom';
import { api } from './api.js';
import { AdminProvider, AlertProvider, useAdmin, useAlerts, Loading, ErrorBoundary } from './core.jsx';
import { inr, fmtTime, fmtDate } from './format.js';
import Dashboard from './pages/Dashboard.jsx';
import { OrdersPage, OrderDetailPage } from './pages/Orders.jsx';
import { QueuePage } from './pages/Queue.jsx';
import { BannersPage } from './pages/Banners.jsx';
import { PriceRequestsPage, PriceRequestDetailPage, PoojaListsPage } from './pages/PriceRequests.jsx';
import { ProductsPage, ProductEditPage } from './pages/Products.jsx';
import { CategoriesPage, CollectionsPage } from './pages/Categories.jsx';
import InventoryPage from './pages/Inventory.jsx';
import DeliveryPage from './pages/Delivery.jsx';
import { EnquiriesPage, EnquiryDetailPage } from './pages/Enquiries.jsx';
import ReportsPage from './pages/Reports.jsx';
import { ReviewsPage } from './pages/Reviews.jsx';
import { SettingsPage, CustomersPage } from './pages/Settings.jsx';
import './styles.css';

const SHOP_URL = window.location.hostname.startsWith('admin.')
  ? `${window.location.protocol}//${window.location.hostname.slice(6)}`
  : 'http://localhost:5180';

const NAV = [
  ['/', '📊', 'Dashboard', 'staff'],
  ['/queue', '🛵', 'Delivery queue', 'staff'],
  ['/orders', '📦', 'Orders', 'staff'],
  ['/price-requests', '🪔', 'Price requests', 'staff'],
  ['/reviews', '⭐', 'Reviews', 'staff'],
  ['/inventory', '📅', 'Stock by date', 'staff'],
  ['/products', '🌸', 'Products', 'manager'],
  ['/categories', '🗂️', 'Categories', 'manager'],
  ['/collections', '🪔', 'Festival collections', 'manager'],
  ['/banners', '🎉', 'Home banners', 'manager'],
  ['/delivery', '🚚', 'Delivery & slots', 'manager'],
  ['/reports', '📈', 'Reports', 'manager'],
  ['/customers', '👥', 'Customers', 'manager'],
  ['/settings', '⚙️', 'Settings', 'staff'],
];

function Login() {
  const { login } = useAdmin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api('/auth/login', { method: 'POST', body: { email, password } });
      login(r.token, r.admin);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="login-wrap">
      <form className="card login-card" onSubmit={submit}>
        <div className="login-brand">🛠️ <strong>Store Admin</strong></div>
        <p className="muted">Authorised staff only.</p>
        <label className="field"><span>Email</span><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
        <label className="field"><span>Password</span><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {error && <div className="alert alert-error">{error}</div>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}

function AlertBanner() {
  const { pending, acknowledge, soundOn, toggleSound } = useAlerts();
  const navigate = useNavigate();
  if (!pending.length) return null;
  return (
    <div className="new-order-banner" role="alert">
      <div className="nob-title"><span className="pulse" aria-hidden="true" /> <strong>{pending.length} new order{pending.length > 1 ? 's' : ''} waiting</strong></div>
      <div className="nob-list">
        {pending.slice(0, 4).map((o) => (
          <div key={o.id} className="nob-item">
            <button className="link" onClick={() => navigate(`/orders/${o.id}`)}>{o.order_number}</button>
            <span>{inr(o.total)} · {o.delivery_type === 'asap' ? '⚡ Express' : `${fmtDate(o.delivery_date)} ${o.slot_label}`} · {fmtTime(o.created_at)}</span>
            <button className="btn btn-sm btn-light" onClick={() => acknowledge(o.id)}>Acknowledge</button>
          </div>
        ))}
      </div>
      <div className="row-gap">
        {pending.length > 2 && <button className="btn btn-sm btn-light nob-more" onClick={() => navigate('/queue')}>See all {pending.length} →</button>}
        {pending.length > 1 && <button className="btn btn-sm btn-light" onClick={() => acknowledge(null)}>Acknowledge all</button>}
        <button className="btn btn-sm btn-light nob-sound" onClick={toggleSound}>{soundOn ? '🔔 Sound on' : '🔕 Sound off'}</button>
      </div>
    </div>
  );
}

function Layout() {
  const { pathname } = useLocation();
  const { admin, logout, can, toast } = useAdmin();
  const { connected, pending, priceTurn, reviewsUnseen, soundOn, toggleSound } = useAlerts();
  const [open, setOpen] = useState(false);
  return (
    <div className="shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <Link to="/" className="side-brand" onClick={() => setOpen(false)}>🌼 <span>Admin</span></Link>
        <nav>
          {NAV.filter(([, , , role]) => can(role)).map(([to, icon, label]) => (
            <NavLink key={to} to={to} end={to === '/'} onClick={() => setOpen(false)}>
              <span aria-hidden="true">{icon}</span> {label}
              {(to === '/orders' || to === '/queue') && pending.length > 0 && <b className="nav-count">{pending.length}</b>}
              {to === '/price-requests' && priceTurn > 0 && <b className="nav-count">{priceTurn}</b>}
              {to === '/reviews' && reviewsUnseen > 0 && <b className="nav-count">{reviewsUnseen}</b>}
            </NavLink>
          ))}
        </nav>
        <div className="side-foot">
          <div className="small"><strong>{admin.name}</strong><br /><span className="muted">{admin.role}</span></div>
          <button className="btn btn-sm btn-ghost" onClick={logout}>Sign out</button>
        </div>
      </aside>
      {open && <div className="side-backdrop" onClick={() => setOpen(false)} />}
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setOpen(!open)} aria-label="Menu">☰</button>
          <span className={`live ${connected ? 'on' : ''}`} title={connected ? 'Live alerts connected' : 'Reconnecting…'}>{connected ? '● Live' : '○ Offline'}</span>
          <button className="btn btn-sm btn-ghost" onClick={toggleSound} title="New-order sound">{soundOn ? '🔔' : '🔕'}</button>
          <a className="btn btn-sm btn-ghost" href={SHOP_URL} target="_blank" rel="noreferrer">View shop ↗</a>
        </header>
        {pathname !== "/queue" && <AlertBanner />}
        <div className="content">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/queue" element={<QueuePage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/orders/:id" element={<OrderDetailPage />} />
            <Route path="/inventory" element={<InventoryPage />} />
            <Route path="/price-requests" element={<PriceRequestsPage />} />
            <Route path="/price-requests/:id" element={<PriceRequestDetailPage />} />
            <Route path="/reviews" element={<ReviewsPage />} />
            {can('manager') && <>
              <Route path="/products" element={<ProductsPage />} />
              <Route path="/products/new" element={<ProductEditPage />} />
              <Route path="/products/:id" element={<ProductEditPage />} />
              <Route path="/categories" element={<CategoriesPage />} />
              <Route path="/collections" element={<CollectionsPage />} />
              <Route path="/banners" element={<BannersPage />} />
              <Route path="/pooja-lists" element={<PoojaListsPage />} />
              <Route path="/delivery" element={<DeliveryPage />} />
              <Route path="/enquiries" element={<EnquiriesPage />} />
              <Route path="/enquiries/:id" element={<EnquiryDetailPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/customers" element={<CustomersPage />} />
            </>}
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
      {toast && <div key={toast.id} className={`toast toast-${toast.kind}`} role="status">{toast.message}</div>}
    </div>
  );
}

function App() {
  const { admin, ready } = useAdmin();
  if (!ready) return <Loading />;
  if (!admin) return <Login />;
  return <AlertProvider><Layout /></AlertProvider>;
}

// Installable admin: register the (no-cache) service worker in the built app only
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ErrorBoundary><AdminProvider><App /></AdminProvider></ErrorBoundary>
    </BrowserRouter>
  </StrictMode>,
);
