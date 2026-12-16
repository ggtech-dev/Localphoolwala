import { Routes, Route, Navigate } from 'react-router-dom';
import { MobileShell, useSession, Gate } from '@phoolwala/shared/shell.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { Badge } from '@phoolwala/shared/ui.jsx';
import { useOrderAlerts, AlertsStrip } from '@phoolwala/shared/alerts.jsx';
import { tr } from '@phoolwala/shared/i18n.jsx';
import { api } from './api.js';
import Welcome from './pages/Welcome.jsx';
import Status from './pages/Status.jsx';
import Orders from './pages/Orders.jsx';
import Menu from './pages/Menu.jsx';
import Reports from './pages/Reports.jsx';
import Profile from './pages/Profile.jsx';
import Packs from './pages/Packs.jsx';

export default function App() {
  return (
    <Gate signIn={<Welcome />}>
      <Shell />
    </Gate>
  );
}

function Shell() {
  const { user } = useSession();
  // count of new orders for the tab bubble (kept fresh by the Orders page as well)
  const fresh = useData(() => (user.status === 'approved' ? api.get('/shop/orders?tab=new') : Promise.resolve([])), [user.status], { pollMs: 10000 });
  const alerts = useOrderAlerts(api, '/shop');
  const packs = useData(() => (user.status === 'approved' && user.shop_type === 'flowers' ? api.get('/shop/subscription-packs') : Promise.resolve(null)), [user.status, user.shop_type], { pollMs: 60000 });

  if (user.status !== 'approved') {
    return (
      <MobileShell sub="Shop Partner" right={<Badge tone={user.status === 'pending' ? 'gold' : 'red'}>{tr(user.status)}</Badge>}>
        <Status />
      </MobileShell>
    );
  }
  return (
    <MobileShell sub="Shop Partner"
      right={<Badge tone={user.accepting ? 'green' : 'red'} dot>{user.accepting ? tr('Open') : tr('Closed')}</Badge>}
      top={<AlertsStrip alerts={alerts} what={tr('Get a sound and popup for every new order, even when the phone is locked.')} />}
      tabs={[
        { to: '/', label: 'Orders', icon: 'receipt', badge: fresh.data?.length || null },
        { to: '/menu', label: 'Menu', icon: { fruits: 'fruit', pooja: 'temple' }[user.shop_type] || 'flower' },
        // monthly daily-pooja-flower packs (flower shops only)
        ...(user.shop_type !== 'flowers' ? [] : [{ to: '/packs', label: 'Daily packs', icon: 'calendar', badge: packs.data?.drops.filter((x) => x.status === 'planned').length || null }]),
        { to: '/reports', label: 'Earnings', icon: 'chart' },
        { to: '/profile', label: 'Shop', icon: 'store' },
      ]}>
      <Routes>
        <Route path="/" element={<Orders onChange={fresh.reload} />} />
        <Route path="/menu" element={<Menu />} />
        {user.shop_type === 'flowers' && <Route path="/packs" element={<Packs />} />}
        <Route path="/reports" element={<Reports />} />
        <Route path="/profile" element={<Profile alerts={alerts} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </MobileShell>
  );
}
