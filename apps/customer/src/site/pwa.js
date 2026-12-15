// App install support.
// - Chrome / Edge / Samsung Internet (Android & desktop) fire `beforeinstallprompt` → we show our own "Install" button.
// - iPhone / iPad Safari has no install prompt → we show "Share → Add to Home Screen" steps instead.
// - Already installed (opened from the home screen) → nothing is shown.
import { useEffect, useState } from 'react';

let deferredPrompt = null;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // keep it for our own button
    deferredPrompt = e;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    localStorage.setItem('pp_installed', '1');
    emit();
  });
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Service worker not registered:', err.message));
  });
}

export function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function platform() {
  const ua = navigator.userAgent || '';
  const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (iOS) return 'ios';
  if (/SamsungBrowser/i.test(ua)) return 'samsung';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

/** { canPrompt, iosSteps, installed, install() } */
export function useInstall() {
  const [, force] = useState(0);
  useEffect(() => {
    const fn = () => force((n) => n + 1);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);

  const installed = isStandalone();
  const os = platform();
  return {
    os,
    installed,
    canPrompt: !installed && Boolean(deferredPrompt),
    // Safari on iPhone/iPad can always add to the home screen, but only by hand
    iosSteps: !installed && os === 'ios',
    async install() {
      if (!deferredPrompt) return 'unavailable';
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      deferredPrompt = null;
      emit();
      return outcome; // 'accepted' | 'dismissed'
    },
  };
}

const DISMISS_KEY = 'pp_install_dismissed_at';
export const installDismissed = () => Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < 7 * 24 * 3600 * 1000;
export const dismissInstall = () => localStorage.setItem(DISMISS_KEY, String(Date.now()));
