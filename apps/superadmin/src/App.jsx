import { useState } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { ConsoleShell, Gate, TitleProvider, useSession } from '@phoolwala/shared/shell.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { api } from './api.js';
import SignIn from './pages/SignIn.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Franchises from './pages/Franchises.jsx';
import Admins from './pages/Admins.jsx';
import Catalog from './pages/Catalog.jsx';
import Orders from './pages/Orders.jsx';
import { Shops, Partners } from './pages/Network.jsx';
import Reports from './pages/Reports.jsx';
import Collections from './pages/Collections.jsx';
import Settings from './pages/Settings.jsx';
import Audit from './pages/Audit.jsx';
import Subscriptions from './pages/Subscriptions.jsx';

export default function App() {
  return <Gate signIn={<SignIn />}><Console /></Gate>;
}

function Console() {
  const { user, signOut } = useSession();
  const [title, setTitle] = useState('');
  // the city list is used by filters on many pages
  const fr = useData(() => api.get('/super/franchises'), []);
  const franchises = fr.data || [];
  return (
    <TitleProvider value={setTitle}>
      <ConsoleShell sub="Head office" user={user} onSignOut={signOut} title={title}
        nav={[
          { section: 'Overview' },
          { to: '/', label: 'Dashboard', icon: 'grid' },
          { to: '/reports', label: 'Reports', icon: 'chart' },
          { to: '/collections', label: 'Cash & UPI', icon: 'rupee' },
          { section: 'Franchise' },
          { to: '/franchises', label: 'Cities & fees', icon: 'building', count: franchises.filter((f) => f.upi_request).length || null },
          { to: '/admins', label: 'City admins', icon: 'shield' },
          { section: 'Marketplace' },
          { to: '/orders', label: 'Orders', icon: 'receipt' },
          { to: '/subscriptions', label: 'Daily flower plans', icon: 'calendar' },
          { to: '/shops', label: 'Shops', icon: 'store' },
          { to: '/partners', label: 'Delivery partners', icon: 'bike' },
          { to: '/catalog', label: 'Catalogue', icon: 'flower' },
          { section: 'Platform' },
          { to: '/settings', label: 'Settings', icon: 'settings' },
          { to: '/audit', label: 'Activity log', icon: 'history' },
        ]}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/franchises" element={<Franchises onChange={fr.reload} />} />
          <Route path="/admins" element={<Admins franchises={franchises} />} />
          <Route path="/catalog" element={<Catalog />} />
          <Route path="/orders" element={<Orders franchises={franchises} />} />
          <Route path="/subscriptions" element={<Subscriptions franchises={franchises} />} />
          <Route path="/shops" element={<Shops franchises={franchises} />} />
          <Route path="/partners" element={<Partners franchises={franchises} />} />
          <Route path="/reports" element={<Reports franchises={franchises} />} />
          <Route path="/collections" element={<Collections franchises={franchises} />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/audit" element={<Audit franchises={franchises} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ConsoleShell>
    </TitleProvider>
  );
}
