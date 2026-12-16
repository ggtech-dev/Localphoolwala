import { useEffect, useRef, useState } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { MobileShell, useSession, Gate } from '@phoolwala/shared/shell.jsx';
import { Badge } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useOrderAlerts, AlertsStrip } from '@phoolwala/shared/alerts.jsx';
import { tr } from '@phoolwala/shared/i18n.jsx';
import { api } from './api.js';
import Welcome from './pages/Welcome.jsx';
import Status from './pages/Status.jsx';
import Home from './pages/Home.jsx';
import Earnings from './pages/Earnings.jsx';
import History from './pages/History.jsx';
import Profile from './pages/Profile.jsx';

export default function App() {
  return <Gate signIn={<Welcome />}><Shell /></Gate>;
}

/**
 * While online, the phone's GPS position is sent every ~15 s so the dispatcher can offer
 * orders to the nearest partner and customers can watch the ride. Stops when offline.
 */
function useLiveLocation(online) {
  const [fix, setFix] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    if (!online) { setFix(null); return undefined; }
    if (!navigator.geolocation) { setFix({ error: 'This device cannot share location' }); return undefined; }
    // Precise GPS first; if it times out (computers have no GPS) switch to the normal network position
    let precise = true;
    let id = null;
    const start = () => {
      id = navigator.geolocation.watchPosition(
        (p) => {
          const pt = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), at: Date.now(), accuracy: p.coords.accuracy };
          setFix(pt);
          if (Date.now() - last.current > 15000) { last.current = Date.now(); api.post('/agent/location', { lat: pt.lat, lng: pt.lng }).catch(() => {}); }
        },
        (e) => {
          if (e.code !== 1 && precise) { precise = false; navigator.geolocation.clearWatch(id); start(); return; }
          setFix((f) => ({ ...(f || {}), error: e.code === 1 ? 'denied' : 'unavailable' }));
        },
        { enableHighAccuracy: precise, maximumAge: precise ? 10000 : 60000, timeout: precise ? 15000 : 30000 },
      );
    };
    start();
    return () => navigator.geolocation.clearWatch(id);
  }, [online, attempt]);
  return { ...(fix || {}), retry: () => { last.current = 0; setFix(null); setAttempt((n) => n + 1); } };
}

function Shell() {
  const { user } = useSession();
  const feed = useData(() => (user.status === 'approved' ? api.get('/agent/feed') : Promise.resolve(null)), [user.status], { pollMs: 4000 });
  const online = !!feed.data?.is_online;
  const fix = useLiveLocation(online);
  const alerts = useOrderAlerts(api, '/agent');

  if (user.status !== 'approved') {
    return <MobileShell sub="Delivery Partner" right={<Badge tone={user.status === 'pending' ? 'gold' : 'red'}>{tr(user.status)}</Badge>}><Status /></MobileShell>;
  }
  return (
    <MobileShell sub="Delivery Partner"
      right={<Badge tone={online ? 'green' : ''} dot>{online ? tr('Online') : tr('Offline')}</Badge>}
      top={<AlertsStrip alerts={alerts} what={tr('Get a sound and popup for every new delivery request, even when the phone is locked.')} />}
      tabs={[
        { to: '/', label: 'Deliver', icon: 'bike', badge: feed.data?.offers?.length || null },
        { to: '/earnings', label: 'Earnings', icon: 'wallet' },
        { to: '/history', label: 'Trips', icon: 'history' },
        { to: '/profile', label: 'Profile', icon: 'user' },
      ]}>
      <Routes>
        <Route path="/" element={<Home feed={feed} fix={fix} />} />
        <Route path="/earnings" element={<Earnings />} />
        <Route path="/history" element={<History />} />
        <Route path="/profile" element={<Profile online={online} alerts={alerts} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </MobileShell>
  );
}
