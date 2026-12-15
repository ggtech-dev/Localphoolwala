import { createContext, useContext, useMemo, useState } from 'react';
import { useLocalStorage } from '@phoolwala/shared/hooks.js';
import { STRINGS } from './site/i18n.js';

/**
 * App state kept on the phone:
 *  - location: where to deliver ({ lat, lng, label, address_id? }) — drives which shops are shown
 *  - cart: one shop at a time (like every food app): { shop: { id, name }, items: { [productId]: { qty, name, price, unit_label, unit_grams, image_url, max_qty } } }
 */
const Ctx = createContext(null);

export function StoreProvider({ children }) {
  const [location, setLocation] = useLocalStorage('phoolwala.location', null);
  const [cart, setCart] = useLocalStorage('phoolwala.cart', { shop: null, items: {} });
  const [conflict, setConflict] = useState(null);   // pending add from another shop
  const [lang, setLang] = useLocalStorage('phoolwala.lang', 'en');   // English / తెలుగు button in the header
  const [dept, setDept] = useState('flowers');   // Flowers or Fruits tab lit in the header (set by the page on screen)

  const value = useMemo(() => {
    const items = Object.entries(cart.items || {}).map(([id, it]) => ({ product_id: Number(id), ...it }));
    const count = items.reduce((s, i) => s + i.qty, 0);
    const subtotal = items.reduce((s, i) => s + i.qty * Number(i.price), 0);

    function setQty(shop, product, qty) {
      if (cart.shop && cart.shop.id !== shop.id && qty > 0 && Object.keys(cart.items).length) {
        setConflict({ shop, product, qty });
        return;
      }
      setCart((c) => {
        const next = { shop: { id: shop.id, name: shop.shop_name || shop.name }, items: { ...(c.shop?.id === shop.id ? c.items : {}) } };
        if (qty <= 0) delete next.items[product.id];
        else next.items[product.id] = { qty, name: product.name, price: product.price, unit_label: product.unit_label, unit_grams: product.unit_grams, image_url: product.image_url, max_qty: Math.min(product.max_qty || 50, product.stock_qty ?? 999) };
        if (!Object.keys(next.items).length) return { shop: null, items: {} };
        return next;
      });
    }
    return {
      location, setLocation,
      dept, setDept,
      lang, setLang: (l) => { setLang(l); document.documentElement.lang = l; },
      t: (key) => STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key,
      nameOf: (obj) => (lang === 'te' && obj?.name_te ? obj.name_te : obj?.name),
      cart, items, count, subtotal,
      qtyOf: (shopId, productId) => (cart.shop?.id === shopId ? cart.items[productId]?.qty || 0 : 0),
      setQty,
      clearCart: () => setCart({ shop: null, items: {} }),
      conflict,
      resolveConflict: (replace) => {
        if (replace && conflict) {
          const { shop, product, qty } = conflict;
          setCart({ shop: { id: shop.id, name: shop.shop_name || shop.name }, items: { [product.id]: { qty, name: product.name, price: product.price, unit_label: product.unit_label, unit_grams: product.unit_grams, image_url: product.image_url, max_qty: Math.min(product.max_qty || 50, product.stock_qty ?? 999) } } });
        }
        setConflict(null);
      },
    };
  }, [location, setLocation, cart, setCart, conflict, lang, setLang, dept]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useStore = () => useContext(Ctx);

/** "?lat=..&lng=.." for API calls */
export const locQuery = (loc) => (loc ? `lat=${loc.lat}&lng=${loc.lng}` : '');
