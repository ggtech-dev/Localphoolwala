// Phone alerts (Web Push) for the rider and shop apps: a sound and popup for a new order offer / new order,
// even when the app is closed or the phone is locked.
// - Android / computers (Chrome, Edge, Samsung Internet): works in the browser and in the installed app.
// - iPhone / iPad: works only after "Add to Home Screen" (iOS 16.4 or newer), so we ask them to install first.
import { useCallback, useEffect, useState } from 'react';
import { Icon } from './icons.jsx';
import { isStandalone, devicePlatform } from './pwa.jsx';
import { useT, getLang, useLang } from './i18n.jsx';

const b64ToBytes = (b64) => {
  const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(s);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const registration = () => navigator.serviceWorker.getRegistration().then((r) => r || navigator.serviceWorker.register('/sw.js'));

/** Called on sign-out: this phone stops getting the old account's alerts (the server drops the dead subscription). */
export async function stopAlertsOnThisDevice() {
  if (!supported()) return;
  try { const reg = await navigator.serviceWorker.getRegistration(); const sub = await reg?.pushManager.getSubscription(); await sub?.unsubscribe(); } catch { /* nothing to stop */ }
}

/**
 * state: 'on' | 'off' | 'blocked' (said "Block" in the browser) | 'install-first' (iPhone, not added to Home Screen)
 *        | 'unsupported' | 'server-off' (no keys on the server) | 'loading'
 */
export function useOrderAlerts(api, base) {
  const [state, setState] = useState('loading');
  const [busy, setBusy] = useState(false);
  const save = useCallback(async (sub) => api.post(`${base}/push/subscribe`, { subscription: sub.toJSON(), lang: getLang() }), [api, base]);

  const check = useCallback(async () => {
    if (!supported()) { setState(devicePlatform() === 'ios' && !isStandalone() ? 'install-first' : 'unsupported'); return; }
    try {
      const { enabled } = await api.get(`${base}/push/key`);
      if (!enabled) { setState('server-off'); return; }
      if (Notification.permission === 'denied') { setState('blocked'); return; }
      const reg = await registration();
      const sub = await reg.pushManager.getSubscription();
      if (sub && Notification.permission === 'granted') { await save(sub); setState('on'); } // keeps the server copy fresh (account, language)
      else setState('off');
    } catch { setState('off'); }
  }, [api, base, save]);
  const lang = useLang();
  useEffect(() => { check(); }, [check, lang]); // also re-saves the language, so alerts come in English or Telugu

  const enable = async () => {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setState(perm === 'denied' ? 'blocked' : 'off'); return false; }
      const { key } = await api.get(`${base}/push/key`);
      const reg = await registration();
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
      await save(sub);
      setState('on');
      return true;
    } catch (e) {
      console.warn('Alerts not turned on:', e.message);
      setState('off');
      return false;
    } finally { setBusy(false); }
  };
  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await api.post(`${base}/push/unsubscribe`, { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
      setState('off');
    } finally { setBusy(false); }
  };
  const test = () => registration().then((reg) => reg.showNotification('LocalPhoolwala', {
    body: getLang() === 'te' ? 'అలర్ట్‌లు పనిచేస్తున్నాయి ✓' : 'Order alerts are working ✓', icon: '/icons/icon-192.png', badge: '/icons/favicon-32.png', tag: 'test',
  }));
  return { state, busy, enable, disable, test };
}

const DISMISS = 'pw_alerts_closed_at';
const dismissedToday = () => { try { return Date.now() - Number(localStorage.getItem(DISMISS) || 0) < 86400e3; } catch { return false; } };

/** Strip at the top of the rider / shop app until alerts are on: "Turn on order alerts  [Turn on] [×]" */
export function AlertsStrip({ alerts, what }) {
  const t = useT();
  const [hidden, setHidden] = useState(dismissedToday);
  const { state, busy, enable } = alerts;
  if (hidden || !['off', 'blocked', 'install-first'].includes(state)) return null;
  const close = () => { try { localStorage.setItem(DISMISS, String(Date.now())); } catch { /* private mode */ } setHidden(true); };
  return (
    <div className={`alerts-strip ${state}`} role="region" aria-label={t('Order alerts')}>
      <span className="alerts-ico" aria-hidden="true"><Icon name="bell" size={20} /></span>
      <div className="grow">
        <strong>{state === 'blocked' ? t('Order alerts are blocked') : t('Turn on order alerts')}</strong>
        <span>{state === 'blocked' ? t('Allow notifications for this site in the browser settings, then reopen the app.')
          : state === 'install-first' ? t('On iPhone, first add this app to your Home Screen (Share → Add to Home Screen), then open it from there.')
            : what}</span>
      </div>
      {state === 'off' && <button type="button" className="btn sm primary" disabled={busy} onClick={enable}>{t('Turn on')}</button>}
      <button type="button" className="btn icon sm ghost" onClick={close} aria-label={t('Not now')}><Icon name="x" size={18} /></button>
    </div>
  );
}

/** A row for the Profile page: on/off switch + "Send a test alert" */
export function AlertsSetting({ alerts, what }) {
  const t = useT();
  const { state, busy, enable, disable, test } = alerts;
  const text = {
    on: t('On — you get a sound and popup even when the phone is locked.'),
    off: what,
    blocked: t('Blocked in the browser. Allow notifications for this site in the browser settings.'),
    'install-first': t('On iPhone, first add this app to your Home Screen (Share → Add to Home Screen), then open it from there.'),
    unsupported: t('This browser cannot show alerts. Use Chrome or install the app.'),
    'server-off': t('Alerts are not set up on the server yet.'),
    loading: '…',
  }[state];
  return (
    <div className="alerts-setting">
      <span className="alerts-ico" aria-hidden="true"><Icon name="bell" size={20} /></span>
      <div className="grow">
        <strong>{t('Order alerts')}</strong>
        <span className="muted small">{text}</span>
      </div>
      {state === 'on' && <button type="button" className="btn sm ghost" onClick={test}>{t('Test')}</button>}
      {state === 'on' && <button type="button" className="btn sm" disabled={busy} onClick={disable}>{t('Turn off')}</button>}
      {state === 'off' && <button type="button" className="btn sm primary" disabled={busy} onClick={enable}>{t('Turn on')}</button>}
    </div>
  );
}
