// "Install app" for the shop, rider, city admin and head office apps (the customer site has its own banner).
// - Chrome / Edge / Samsung Internet (Android and computers) fire `beforeinstallprompt` → one-tap "Install".
// - iPhone / iPad Safari has no install prompt → "Share, then Add to Home Screen" steps.
// - Already opened from the home screen, or closed by the user in the last 7 days → nothing is shown.
import { useEffect, useState } from 'react';
import { Icon } from './icons.jsx';
import { useT, tr } from './i18n.jsx';

let deferredPrompt = null;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; emit(); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; emit(); });
}

/** The service worker only makes the app installable; it caches nothing (orders and money are always live). */
export function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Service worker not registered:', err.message));
  });
}

export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

export function devicePlatform() {
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/SamsungBrowser/i.test(ua)) return 'samsung';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

export function useInstall() {
  const [, force] = useState(0);
  useEffect(() => { const fn = () => force((n) => n + 1); listeners.add(fn); return () => listeners.delete(fn); }, []);
  const installed = isStandalone();
  const os = devicePlatform();
  return {
    os, installed,
    canPrompt: !installed && Boolean(deferredPrompt),
    iosSteps: !installed && os === 'ios',
    async install() {
      if (!deferredPrompt) return 'unavailable';
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      deferredPrompt = null; emit();
      return outcome;
    },
  };
}

const KEY = 'pw_install_closed_at';
const closedRecently = () => { try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < 7 * 86400e3; } catch { return false; } };

/** Slim strip at the top of the page: "Install Phoolwala Rider on this phone  [Install] [×]" */
export function InstallStrip({ appName: name }) {
  const appName = name || (typeof document !== 'undefined' && document.querySelector('meta[name="apple-mobile-web-app-title"]')?.content) || 'LocalPhoolwala';
  const { canPrompt, iosSteps, install, os } = useInstall();
  const where = os === 'desktop' ? tr('this computer') : tr('this phone');
  const [hidden, setHidden] = useState(closedRecently);
  const [steps, setSteps] = useState(false);
  if (hidden || (!canPrompt && !iosSteps)) return null;
  const close = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ } setHidden(true); };
  return (
    <div className="install-strip" role="region" aria-label={tr('Install {app}', { app: appName })}>
      <img src="/icons/icon-192.png" alt="" width="36" height="36" />
      <div className="grow">
        <strong>{tr('Install {app} on {where}', { app: appName, where })}</strong>
        {steps
          ? <span>{tr('Tap')} <b>{tr('Share')}</b> <Icon name="upload" size={14} /> {tr('at the bottom of Safari, then')} <b>{tr('Add to Home Screen')}</b>.</span>
          : <span>{os === 'desktop' ? tr('Opens in its own window, straight from the taskbar.') : tr('Opens in one tap from your home screen, full screen.')}</span>}
      </div>
      {!steps && (
        <button type="button" className="btn sm" onClick={async () => {
          if (canPrompt) { if ((await install()) === 'accepted') setHidden(true); } else setSteps(true);
        }}>{tr('Install')}</button>
      )}
      <button type="button" className="btn icon sm ghost" onClick={close} aria-label={tr('Not now')}><Icon name="x" size={18} /></button>
    </div>
  );
}

/** A full "Download the app" button for sign-in screens (riders and shop owners see it before they sign in).
 *  Shows only when this browser can install the app; on iPhone it opens the two Safari steps. */
export function InstallAppButton({ label = 'Download the app' }) {
  const appName = (typeof document !== 'undefined' && document.querySelector('meta[name="apple-mobile-web-app-title"]')?.content) || 'LocalPhoolwala';
  const { canPrompt, iosSteps, install, os } = useInstall();
  const [steps, setSteps] = useState(false);
  const [done, setDone] = useState(false);
  if (done || (!canPrompt && !iosSteps)) return null;
  return (
    <div className="install-app">
      <button type="button" className="btn block install-app-btn" onClick={async () => {
        if (canPrompt) { if ((await install()) === 'accepted') setDone(true); } else setSteps(true);
      }}>
        <img src="/icons/icon-192.png" alt="" width="28" height="28" />
        <span><b>{label}</b><small>{appName} · {os === 'desktop' ? tr('opens in its own window') : tr('one tap from your home screen')}</small></span>
      </button>
      {steps && <p className="install-app-steps">{tr('Tap')} <b>{tr('Share')}</b> <Icon name="upload" size={14} /> {tr('at the bottom of Safari, then')} <b>{tr('Add to Home Screen')}</b>.</p>}
    </div>
  );
}
