import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, getToken, setToken } from './api.js';
import { STRINGS } from './i18n.js';

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const CART_KEY = 'pp_cart_v1';
const LANG_KEY = 'pp_lang';

export function cartKey(productId, options = {}) {
  const sorted = Object.keys(options).sort().map((k) => `${k}:${options[k]}`).join('|');
  return `${productId}#${sorted}`;
}

function loadCart() {
  try {
    const items = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

export function AppProvider({ children }) {
  const [config, setConfig] = useState(null);
  const [configError, setConfigError] = useState(null);
  const [customer, setCustomer] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [cart, setCart] = useState(loadCart);
  const [lang, setLangState] = useState(() => localStorage.getItem(LANG_KEY) || 'en');
  const [toast, setToast] = useState(null);
  const syncTimer = useRef(null);

  // ---- Store config (departments, payment methods, today in IST) ----
  const loadConfig = useCallback(() => {
    setConfigError(null);
    api('/config').then(setConfig).catch((e) => setConfigError(e.message));
  }, []);
  useEffect(loadConfig, [loadConfig]);

  // ---- Language ----
  const setLang = (l) => {
    setLangState(l);
    localStorage.setItem(LANG_KEY, l);
    document.documentElement.lang = l;
  };
  const t = useCallback((key) => STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key, [lang]);
  /** Pick Telugu name when available and Telugu is selected */
  const nameOf = useCallback((obj) => (lang === 'te' && obj?.name_te ? obj.name_te : obj?.name), [lang]);

  // ---- Toast ----
  const notify = useCallback((message, kind = 'ok') => {
    setToast({ message, kind, id: Date.now() });
  }, []);
  useEffect(() => {
    if (!toast) return undefined;
    const tm = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(tm);
  }, [toast]);

  // ---- Cart (works signed-out; synced to the account after sign-in) ----
  useEffect(() => {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
    if (customer) {
      clearTimeout(syncTimer.current);
      syncTimer.current = setTimeout(() => {
        api('/me/cart', { method: 'PUT', body: { items: cart } }).catch(() => {});
      }, 800);
    }
  }, [cart, customer]);

  const addToCart = useCallback((line) => {
    const key = cartKey(line.product_id, line.options);
    setCart((cur) => {
      const existing = cur.find((i) => i.key === key);
      if (existing) {
        const qty = Math.min(Number(line.max_qty || 1000), Number(existing.quantity) + Number(line.quantity));
        return cur.map((i) => (i.key === key ? { ...i, quantity: qty } : i));
      }
      return [...cur, { ...line, key }];
    });
  }, []);
  const updateQty = useCallback((key, quantity) => setCart((cur) => cur.map((i) => (i.key === key ? { ...i, quantity } : i))), []);
  const removeFromCart = useCallback((key) => setCart((cur) => cur.filter((i) => i.key !== key)), []);
  const clearCart = useCallback(() => setCart([]), []);
  const cartCount = cart.length;

  // ---- Customer session ----
  const signIn = useCallback(async (token, cust) => {
    setToken(token);
    setCustomer(cust);
    api('/me').then(setCustomer).catch(() => {}); // adds first-order offer status
    // Merge any cart saved on the account with the current browser cart
    try {
      const saved = await api('/me/cart');
      if (saved.items?.length) {
        setCart((cur) => {
          const keys = new Set(cur.map((i) => i.key));
          return [...cur, ...saved.items.filter((i) => i.key && !keys.has(i.key))];
        });
      }
    } catch {
      /* ignore */
    }
  }, []);

  const signOut = useCallback(() => {
    setToken(null);
    setCustomer(null);
  }, []);

  useEffect(() => {
    if (!getToken()) {
      setAuthReady(true);
      return;
    }
    api('/me')
      .then(setCustomer)
      .catch(() => setToken(null))
      .finally(() => setAuthReady(true));
  }, []);

  useEffect(() => {
    const onExpire = () => setCustomer(null);
    window.addEventListener('pp-auth-expired', onExpire);
    return () => window.removeEventListener('pp-auth-expired', onExpire);
  }, []);

  const fruitsEnabled = Boolean(config?.departments?.some((d) => d.code === 'fruits'));

  const value = useMemo(
    () => ({
      config, configError, loadConfig, fruitsEnabled,
      lang, setLang, t, nameOf,
      customer, setCustomer, authReady, signIn, signOut,
      cart, cartCount, addToCart, updateQty, removeFromCart, clearCart, setCart,
      toast, notify,
    }),
    [config, configError, loadConfig, fruitsEnabled, lang, t, nameOf, customer, authReady, signIn, signOut, cart, cartCount, addToCart, updateQty, removeFromCart, clearCart, toast, notify],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
