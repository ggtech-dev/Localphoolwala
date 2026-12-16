import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Load data with loading / error state. `reload()` refetches; `pollMs` refreshes quietly in the background
 * (paused while the tab is hidden).
 */
export function useData(fn, deps = [], { pollMs = 0 } = {}) {
  const [state, setState] = useState({ data: undefined, error: null, loading: true });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const alive = useRef(true);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fnRef.current();
      if (alive.current) setState({ data, error: null, loading: false });
      return data;
    } catch (error) {
      if (alive.current) setState((s) => ({ data: quiet ? s.data : undefined, error, loading: false }));
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    load();
    return () => { alive.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    if (!pollMs) return undefined;
    const id = setInterval(() => { if (document.visibilityState === 'visible') load(true); }, pollMs);
    return () => clearInterval(id);
  }, [pollMs, load]);

  return { ...state, reload: () => load(true), setData: (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}

/** Current GPS position (asks permission). */
export const LOCATION_DENIED = 'Location permission is off. Click the 🔒 / location icon in the address bar, allow location for this site, then try again.';

/**
 * Current position. Tries precise GPS first; if that times out (laptops and desktops have no GPS),
 * falls back to the normal Wi-Fi / network position so the button still works.
 */
export function getPosition({ timeout = 12000 } = {}) {
  const once = (opts) => new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), accuracy: p.coords.accuracy }),
      reject,
      opts,
    );
  });
  if (!navigator.geolocation) return Promise.reject(new Error('This device cannot share location'));
  return once({ enableHighAccuracy: true, timeout, maximumAge: 30000 })
    .catch((e) => (e.code === 1 ? Promise.reject(e) : once({ enableHighAccuracy: false, timeout: 20000, maximumAge: 120000 })))
    .catch((e) => {
      throw new Error(e.code === 1 ? LOCATION_DENIED : 'Could not get your location. Check that location is on for this device, then try again.');
    });
}

export function useLocalStorage(key, initial) {
  const [v, setV] = useState(() => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : initial; } catch { return initial; }
  });
  useEffect(() => {
    if (v === undefined || v === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v));
  }, [key, v]);
  return [v, setV];
}

/** Ticks every second (countdowns) */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

/** Short chime for new orders / offers (Web Audio, no file needed) */
export function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1175, 1568].forEach((f, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.16);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.16 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.16 + 0.3);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + i * 0.16); o.stop(ctx.currentTime + i * 0.16 + 0.32);
    });
    // phones allow vibration only after the person has tapped the page once (the phone alert vibrates anyway)
    const tapped = navigator.userActivation ? navigator.userActivation.hasBeenActive : true;
    if (navigator.vibrate && tapped) navigator.vibrate([120, 60, 120]);
  } catch { /* sound not available */ }
}
