import { useState } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { ConsoleShell, Gate, TitleProvider, useSession } from '@phoolwala/shared/shell.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { api } from './api.js';
import SignIn from './pages/SignIn.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Orders from './pages/Orders.jsx';
import Shops from './pages/Shops.jsx';
import Partners from './pages/Partners.jsx';
import Customers from './pages/Customers.jsx';
import Settlements from './pages/Settlements.jsx';
import Reports from './pages/Reports.jsx';
import Collections from './pages/Collections.jsx';
import Settings from './pages/Settings.jsx';
import Audit from './pages/Audit.jsx';
import PriceRequests from './pages/PriceRequests.jsx';
import Subscriptions from './pages/Subscriptions.jsx';
import ItemRequests from './pages/ItemRequests.jsx';
import Areas from './pages/Areas.jsx';

export default function App() {
  return <Gate signIn={<SignIn />}><Console /></Gate>;
}

function Console() {
  const { user, signOut } = useSession();
  const [title, setTitle] = useState('');
  const dash = useData(() => api.get('/admin/dashboard'), [], { pollMs: 15000 });
  const c = dash.data?.counts || {};
  return (
    <TitleProvider value={setTitle}>
      <ConsoleShell sub={`City Admin · ${user.franchise_name}`} user={user} onSignOut={signOut} title={title}
        nav={[
          { section: 'Operations' },
          { to: '/', label: 'Dashboard', icon: 'grid' },
          { to: '/orders', label: 'Orders', icon: 'receipt', count: c.orders_need_partner || null },
          { to: '/price-requests', label: 'Price requests', icon: 'list', count: c.price_requests_waiting || null },
          { to: '/subscriptions', label: 'Daily flower plans', icon: 'calendar', count: c.subscriptions_waiting || null },
          { section: 'Partners' },
          { to: '/shops', label: 'Shops', icon: 'store', count: c.shops_pending || null },
          { to: '/areas', label: 'Areas', icon: 'pin' },
          { to: '/item-requests', label: 'Item approvals', icon: 'temple', count: c.item_requests_waiting || null },
          { to: '/partners', label: 'Delivery partners', icon: 'bike', count: c.agents_pending || null },
          { to: '/customers', label: 'Customers', icon: 'users' },
          { section: 'Money' },
          { to: '/collections', label: 'Cash & UPI', icon: 'rupee', count: (user.role === 'manager' && c.upi_unverified) || null },
          { to: '/settlements', label: 'Settlements', icon: 'wallet' },
          { to: '/reports', label: 'Reports', icon: 'chart' },
          { section: 'Admin' },
          { to: '/settings', label: 'City settings', icon: 'settings' },
          { to: '/audit', label: 'Activity log', icon: 'history' },
        ]}>
        <Routes>
          <Route path="/" element={<Dashboard dash={dash} />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/price-requests" element={<PriceRequests onChange={dash.reload} />} />
          <Route path="/subscriptions" element={<Subscriptions onChange={dash.reload} />} />
          <Route path="/shops" element={<Shops onChange={dash.reload} />} />
          <Route path="/areas" element={<Areas />} />
          <Route path="/item-requests" element={<ItemRequests onChange={dash.reload} />} />
          <Route path="/partners" element={<Partners onChange={dash.reload} />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/collections" element={<Collections onChange={dash.reload} />} />
          <Route path="/settlements" element={<Settlements />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/audit" element={<Audit />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ConsoleShell>
    </TitleProvider>
  );
}
