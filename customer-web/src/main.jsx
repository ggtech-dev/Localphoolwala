import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom';
import { AppProvider, useApp } from './store.jsx';
import { Header, BottomNav, Footer, Toast, Empty, Spinner, ErrorBox, ErrorBoundary, InstallBanner, ContactFab, BackBar } from './components.jsx';
import { registerServiceWorker } from './pwa.js';
import Home from './pages/Home.jsx';
import { FlowersHome, CategoryPage, FruitsPage, SearchPage } from './pages/Browse.jsx';
import ProductPage from './pages/Product.jsx';
import CartPage from './pages/Cart.jsx';
import CheckoutPage from './pages/Checkout.jsx';
import { OrdersPage, OrderDetailPage } from './pages/Orders.jsx';
import { AccountPage, LoginPage } from './pages/Account.jsx';
import EventPlanner from './pages/EventPlanner.jsx';
import { PoojaRequestPage, PriceRequestPage } from './pages/PoojaPrice.jsx';
// Fonts stored with the shop (no Google link): Poppins for headings and buttons, Noto Sans Telugu for Telugu.
// Only the Latin / Telugu letter sets are loaded, and a Telugu file downloads only when Telugu text is on screen.
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';
import '@fontsource/noto-sans-telugu/telugu-400.css';
import '@fontsource/noto-sans-telugu/telugu-600.css';
import '@fontsource/noto-sans-telugu/telugu-700.css';
import './styles.css';

registerServiceWorker();

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

function Shell() {
  const { config, configError, loadConfig } = useApp();
  if (configError) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return (
      <div className="boot">
        <img src="/icons/icon-192.png" alt="" width="72" height="72" />
        <div className="container narrow" style={{ textAlign: 'center' }}>
          <h2>{offline ? 'You are offline' : 'The shop could not be opened'}</h2>
          <p className="muted">{offline ? 'Connect to the internet to see today’s flowers, fruits and prices.' : configError}</p>
          <button className="btn btn-primary" onClick={loadConfig}>Try again</button>
        </div>
      </div>
    );
  }
  if (!config) return <div className="boot"><img src="/icons/icon-192.png" alt="" width="72" height="72" /><Spinner label="Opening the shop…" /></div>;
  return (
    <>
      <Header />
      <main id="main">
        <BackBar />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/flowers" element={<FlowersHome />} />
          <Route path="/flowers/:slug" element={<CategoryPage />} />
          <Route path="/fruits" element={<FruitsPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/p/:slug" element={<ProductPage />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/orders/:id" element={<OrderDetailPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/event-planner" element={<EventPlanner />} />
          <Route path="/pooja/:slug" element={<PoojaRequestPage />} />
          <Route path="/price-requests/:id" element={<PriceRequestPage />} />
          <Route path="*" element={<div className="container page"><Empty title="Page not found"><Link to="/" className="btn btn-primary">Go home</Link></Empty></div>} />
        </Routes>
      </main>
      <Footer />
      <InstallBanner />
      <ContactFab />
      <BottomNav />
      <Toast />
    </>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AppProvider>
        <ScrollToTop />
        <ErrorBoundary><Shell /></ErrorBoundary>
      </AppProvider>
    </BrowserRouter>
  </StrictMode>,
);
