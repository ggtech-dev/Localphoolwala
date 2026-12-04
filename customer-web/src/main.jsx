import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom';
import { AppProvider, useApp } from './store.jsx';
import { Header, BottomNav, Footer, Toast, Empty, Spinner, ErrorBox, ErrorBoundary } from './components.jsx';
import Home from './pages/Home.jsx';
import { FlowersHome, CategoryPage, FruitsPage, SearchPage } from './pages/Browse.jsx';
import ProductPage from './pages/Product.jsx';
import CartPage from './pages/Cart.jsx';
import CheckoutPage from './pages/Checkout.jsx';
import { OrdersPage, OrderDetailPage } from './pages/Orders.jsx';
import { AccountPage, LoginPage } from './pages/Account.jsx';
import EventPlanner from './pages/EventPlanner.jsx';
import './styles.css';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

function Shell() {
  const { config, configError, loadConfig } = useApp();
  if (configError) {
    return <div className="container page"><ErrorBox message={`Shop is unavailable: ${configError}`} onRetry={loadConfig} /></div>;
  }
  if (!config) return <div className="container page"><Spinner label="Opening the shop…" /></div>;
  return (
    <>
      <Header />
      <main id="main">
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
          <Route path="*" element={<div className="container page"><Empty title="Page not found"><Link to="/" className="btn btn-primary">Go home</Link></Empty></div>} />
        </Routes>
      </main>
      <Footer />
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
