import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, getToken, setToken } from './api.js';

// ---------------------------------------------------------------------------
// Admin session + toasts
// ---------------------------------------------------------------------------
const AdminContext = createContext(null);
export const useAdmin = () => useContext(AdminContext);
export const RANK = { staff: 1, manager: 2, owner: 3 };

export function AdminProvider({ children }) {
  const [admin, setAdmin] = useState(null);
  const [ready, setReady] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (!getToken()) { setReady(true); return; }
    api('/auth/me').then(setAdmin).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);
  useEffect(() => {
    const onExpire = () => setAdmin(null);
    window.addEventListener('pp-admin-expired', onExpire);
    return () => window.removeEventListener('pp-admin-expired', onExpire);
  }, []);
  useEffect(() => {
    if (!toast) return undefined;
    const tm = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(tm);
  }, [toast]);

  const login = (token, a) => { setToken(token); setAdmin(a); };
  const logout = () => { setToken(null); setAdmin(null); };
  const can = (role) => admin && RANK[admin.role] >= RANK[role];
  const notify = useCallback((message, kind = 'ok') => setToast({ message, kind, id: Date.now() }), []);

  return <AdminContext.Provider value={{ admin, ready, login, logout, can, notify, toast }}>{children}</AdminContext.Provider>;
}

// ---------------------------------------------------------------------------
// Live order alerts: Server-Sent Events + sound + browser notification
// ---------------------------------------------------------------------------
const AlertContext = createContext(null);
export const useAlerts = () => useContext(AlertContext);

function beep(ctx) {
  // Two-tone chime generated with Web Audio (no sound file needed)
  const now = ctx.currentTime;
  [[880, 0], [1175, 0.18], [880, 0.6], [1175, 0.78]].forEach(([freq, t]) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, now + t);
    g.gain.exponentialRampToValueAtTime(0.35, now + t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.16);
    o.connect(g).connect(ctx.destination);
    o.start(now + t);
    o.stop(now + t + 0.2);
  });
}

export function AlertProvider({ children }) {
  const { admin } = useAdmin();
  const [pending, setPending] = useState([]); // unacknowledged new orders
  const [priceTurn, setPriceTurn] = useState(0); // pooja price requests waiting for the shop
  const [reviewsUnseen, setReviewsUnseen] = useState(0); // customer reviews not read yet
  const [connected, setConnected] = useState(false);
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem('pp_sound') !== 'off');
  const [version, setVersion] = useState(0); // bump to refresh open lists
  const audioRef = useRef(null);
  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;

  const refreshPending = useCallback(() => {
    api('/orders?unacknowledged=1').then((r) => setPending(r.orders)).catch(() => {});
    api('/price-requests/count').then((r) => setPriceTurn(r.turn)).catch(() => {});
    api('/reviews/count').then((r) => setReviewsUnseen(r.unseen)).catch(() => {});
  }, []);

  const unlockAudio = useCallback(() => {
    if (!audioRef.current) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioRef.current = new AC();
    }
    audioRef.current?.resume?.();
  }, []);

  // Browsers only allow sound after the first click on the page
  useEffect(() => {
    const h = () => unlockAudio();
    window.addEventListener('pointerdown', h, { once: true });
    return () => window.removeEventListener('pointerdown', h);
  }, [unlockAudio]);

  useEffect(() => {
    if (!admin) return undefined;
    let es;
    let closed = false;
    let retry;
    const connect = async () => {
      try {
        const { ticket } = await api('/stream-ticket');
        if (closed) return;
        es = new EventSource(`/api/admin/events?ticket=${encodeURIComponent(ticket)}`);
        es.onopen = () => setConnected(true);
        es.onerror = () => {
          setConnected(false);
          es.close();
          if (!closed) retry = setTimeout(connect, 5000); // new ticket each time
        };
        es.addEventListener('order.created', (e) => {
          const o = JSON.parse(e.data);
          refreshPending();
          setVersion((v) => v + 1);
          if (soundRef.current && audioRef.current) beep(audioRef.current);
          if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
            new Notification(`New order ${o.order_number}`, { body: `₹${o.total} · ${o.slot_label || ''}` });
          }
        });
        // A new pooja list or a customer's counter-offer: ring once and refresh
        es.addEventListener('price.updated', (e) => {
          const d = JSON.parse(e.data || '{}');
          refreshPending();
          setVersion((v) => v + 1);
          if (d.turn === 'shop') {
            if (soundRef.current && audioRef.current) beep(audioRef.current);
            if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
              new Notification(d.kind === 'counter' ? 'Customer offered a price' : 'New pooja price request', { body: 'Open Price requests' });
            }
          }
        });
        for (const ev of ['order.updated', 'order.acknowledged', 'enquiry.created', 'enquiry.updated', 'review.created']) {
          es.addEventListener(ev, () => { refreshPending(); setVersion((v) => v + 1); });
        }
      } catch {
        if (!closed) retry = setTimeout(connect, 5000);
      }
    };
    connect();
    refreshPending();
    const poll = setInterval(refreshPending, 30000); // fallback if the stream drops
    return () => { closed = true; es?.close(); clearTimeout(retry); clearInterval(poll); };
  }, [admin, refreshPending]);

  // Keep ringing every 20 s while orders are waiting
  useEffect(() => {
    if (!pending.length || !soundOn) return undefined;
    const iv = setInterval(() => audioRef.current && beep(audioRef.current), 20000);
    return () => clearInterval(iv);
  }, [pending.length, soundOn]);

  const acknowledge = async (id) => {
    await api(id ? `/orders/${id}/acknowledge` : '/orders/acknowledge-all', { method: 'POST' });
    refreshPending();
  };
  const toggleSound = () => {
    unlockAudio();
    const next = !soundOn;
    setSoundOn(next);
    localStorage.setItem('pp_sound', next ? 'on' : 'off');
    if (next && audioRef.current) beep(audioRef.current);
  };
  // One beep (if sound is on) — e.g. when a Later order moves into the Delivery queue's Now list
  const ring = useCallback(() => { if (soundRef.current && audioRef.current) beep(audioRef.current); }, []);
  const enableBrowserNotifications = () => 'Notification' in window && Notification.requestPermission();

  return (
    <AlertContext.Provider value={{ pending, priceTurn, reviewsUnseen, ring, connected, soundOn, toggleSound, acknowledge, version, enableBrowserNotifications, refreshPending }}>
      {children}
    </AlertContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Small UI helpers
// ---------------------------------------------------------------------------
export function useLoad(path, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const load = useCallback(() => {
    if (!path) return;
    setState((s) => ({ ...s, loading: true, error: null }));
    api(path).then((data) => setState({ data, loading: false, error: null })).catch((e) => setState({ data: null, loading: false, error: e.message }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(load, [load]);
  return { ...state, reload: load, setData: (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}

export const Loading = () => <div className="loading"><span className="spinner" /> Loading…</div>;
export const ErrorMsg = ({ error }) => (error ? <div className="alert alert-error">{error}</div> : null);

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function DeptTabs({ value, onChange }) {
  return (
    <div className="dept-switch" role="tablist" aria-label="Department">
      <button role="tab" aria-selected={value === 'flowers'} className={value === 'flowers' ? 'on' : ''} onClick={() => onChange('flowers')}>🌸 Flowers</button>
      <button role="tab" aria-selected={value === 'fruits'} className={value === 'fruits' ? 'on fruits' : ''} onClick={() => onChange('fruits')}>🍎 Fruits</button>
    </div>
  );
}

/** Run an async action with toast feedback */
export function useAction() {
  const { notify } = useAdmin();
  const [busy, setBusy] = useState(false);
  const run = async (fn, okMsg) => {
    setBusy(true);
    try {
      const r = await fn();
      if (okMsg) notify(okMsg);
      return r;
    } catch (e) {
      notify(e.message, 'error');
      return undefined; // callers check for a result
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

// ---------------------------------------------------------------------------
// Error boundary: show a friendly message instead of a blank page
// ---------------------------------------------------------------------------
import { Component } from 'react';
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error('UI error', error, info?.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 32, textAlign: 'center' }}>
        <h2>Something went wrong on this page.</h2>
        <p style={{ color: '#666' }}>{String(this.state.error.message || this.state.error)}</p>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}
