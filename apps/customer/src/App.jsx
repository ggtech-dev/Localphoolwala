import { useState } from 'react';
import { Routes, Route, Link, useLocation, Navigate } from 'react-router-dom';
import { useEffect } from 'react';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { api } from './api.js';
import { Header, BottomNav, Footer, InstallBanner, ContactFab } from './site/components.jsx';
import { Modal, Button } from '@phoolwala/shared/ui.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { money } from '@phoolwala/shared/format.js';
import { useStore, MAX_SHOPS } from './store.jsx';
import { LocationModal, LocationWelcome } from './components/Location.jsx';
import Home from './pages/Home.jsx';
import Category from './pages/Category.jsx';
import Fruits from './pages/Fruits.jsx';
import Pooja from './pages/Pooja.jsx';
import Product from './pages/Product.jsx';
import Shops from './pages/Shops.jsx';
import Shop from './pages/Shop.jsx';
import Search from './pages/Search.jsx';
import Cart from './pages/Cart.jsx';
import Orders from './pages/Orders.jsx';
import OrderDetail from './pages/OrderDetail.jsx';
import Account from './pages/Account.jsx';
import Login from './pages/Login.jsx';
import { PoojaRequestPage, PriceRequestPage } from './pages/PoojaPrice.jsx';
import { SubscribePage, SubscriptionPage } from './pages/Subscribe.jsx';

export default function App() {
  const store = useStore();
  const { user } = useSession();
  const [locOpen, setLocOpen] = useState(false);
  const { pathname } = useLocation();
  const config = useData(() => api.get('/public/config'), []);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  if (!store.location && !['/login', '/account'].includes(pathname)) {
    return <LocationWelcome />;
  }

  const showCartBar = store.count > 0 && !['/cart', '/login'].includes(pathname) && !pathname.startsWith('/orders/');
  const home = pathname === '/';
  // pages drawn in the original LocalPhoolwala look (pooja stores, pooja price talk, fruits, daily-flower subscription)
  const lpPage = pathname === '/pooja' || pathname.startsWith('/pooja/') || pathname.startsWith('/price-requests/') || pathname === '/fruits'
    || pathname === '/subscribe' || pathname.startsWith('/subscriptions/');
  return (
    <div className="app">
      {/* Original LocalPhoolwala header (search, తెలుగు, track order, cart, Flowers / Fruits / Shops / Events tabs) */}
      <div className="lp lp-chrome"><Header onLocation={() => setLocOpen(true)} /></div>
      {home ? <div className="lp lp-home"><Home /></div> : lpPage ? (
        <Routes>
          <Route path="/pooja/:slug" element={<PoojaRequestPage />} />
          <Route path="/price-requests/:id" element={<PriceRequestPage />} />
          <Route path="/fruits" element={<Fruits />} />
          <Route path="/pooja" element={<Pooja />} />
          <Route path="/subscribe" element={<SubscribePage />} />
          <Route path="/subscriptions/:id" element={<SubscriptionPage />} />
        </Routes>
      ) : (
        <main className="page">
        <Routes>
          <Route path="/category/:slug" element={<Category />} />
          <Route path="/product/:id" element={<Product />} />
          <Route path="/shops" element={<Shops />} />
          <Route path="/shop/:id" element={<Shop />} />
          <Route path="/search" element={<Search />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/orders/:id" element={<OrderDetail />} />
          <Route path="/account" element={<Account />} />
          <Route path="/login" element={<Login />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </main>
      )}
      <div className="lp lp-chrome">
        <Footer phone={config.data?.support_phone} />
        <InstallBanner />
        <ContactFab phone={config.data?.support_phone} />
        <BottomNav />
      </div>

      {showCartBar && (
        <Link to="/cart" className="cart-bar">
          <Icon name="bag" />
          <span className="grow">
            <b>{store.count} item{store.count > 1 ? 's' : ''} · {money(store.subtotal)}</b>
            <span className="small" style={{ display: 'block', opacity: 0.85 }}>
              from {store.firstShop?.name}{store.shops.length > 1 ? ` + ${store.shops.length - 1} more · one delivery` : ''}
            </span>
          </span>
          <span className="strong">View cart</span> <Icon name="chevron" size={16} />
        </Link>
      )}

      <LocationModal open={locOpen} onClose={() => setLocOpen(false)} />

      <Modal open={!!store.conflict} title="Your cart has 3 shops" onClose={() => store.resolveConflict(false)}
        footer={<>
          <Button variant="secondary" onClick={() => store.resolveConflict(false)}>Keep current cart</Button>
          <Button onClick={() => store.resolveConflict(true)}>Start new cart</Button>
        </>}>
        <p>One rider can collect from up to {MAX_SHOPS} shops: <b>{store.shops.map((s) => s.name).join(', ')}</b>.</p>
        <p className="muted">Start a new cart with <b>{store.conflict?.shop?.shop_name}</b>? Your current cart will be cleared. Or keep it and remove a shop on the cart page first.</p>
      </Modal>
    </div>
  );
}
