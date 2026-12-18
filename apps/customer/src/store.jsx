import { createContext, useContext, useMemo, useState } from 'react';
import { useLocalStorage } from '@phoolwala/shared/hooks.js';
import { STRINGS } from './site/i18n.js';

/** A combined order can have items from at most this many shops (head office setting group_max_shops, default 3) */
export const MAX_SHOPS = 3;

/**
 * App state kept on the phone:
 *  - location: where to deliver ({ lat, lng, label, address_id? }) — drives which shops are shown
 *  - cart: items from up to 3 nearby shops (flowers + pooja items + fruits) — ONE order, ONE rider, ONE delivery charge.
 *      { shops: { [shopId]: { id, name, shop_type, items: { [productId]: { qty, name, price, unit_label, unit_grams, image_url, max_qty, department } } } },
 *        order: [shopId, ...] }   (order = the order shops were added in, for the cart page)
 */
const Ctx = createContext(null);
const EMPTY = { shops: {}, order: [] };

/** carts saved before combined orders were possible: { shop, items } → the new shape */
function upgrade(c) {
  if (!c || typeof c !== 'object') return EMPTY;
  if (c.shops && Array.isArray(c.order)) return c;
  if (c.shop?.id && c.items && Object.keys(c.items).length) {
    return { shops: { [c.shop.id]: { id: c.shop.id, name: c.shop.name, shop_type: c.shop.shop_type || null, items: c.items } }, order: [c.shop.id] };
  }
  return EMPTY;
}

const line = (product) => ({
  name: product.name, name_te: product.name_te || null, price: product.price, unit_label: product.unit_label, unit_grams: product.unit_grams,
  image_url: product.image_url, department: product.department || null,
  max_qty: product.max_qty || 50,   // stock does not limit orders (only the shop's on/off switch)
});

export function StoreProvider({ children }) {
  const [location, setLocation] = useLocalStorage('phoolwala.location', null);
  const [rawCart, setCart] = useLocalStorage('phoolwala.cart', EMPTY);
  const [conflict, setConflict] = useState(null);   // pending add from a 4th shop
  const [lang, setLang] = useLocalStorage('phoolwala.lang', 'en');   // English / తెలుగు button in the header
  const [dept, setDept] = useState('flowers');   // Flowers / Fruits / Pooja tab lit in the header (set by the page on screen)

  const value = useMemo(() => {
    const cart = upgrade(rawCart);
    const shops = cart.order.map((id) => cart.shops[id]).filter(Boolean).map((s) => {
      const items = Object.entries(s.items || {}).map(([pid, it]) => ({ product_id: Number(pid), shop_id: s.id, shop_name: s.name, ...it }));
      return { ...s, items, count: items.reduce((n, i) => n + i.qty, 0), subtotal: items.reduce((n, i) => n + i.qty * Number(i.price), 0) };
    });
    const items = shops.flatMap((s) => s.items);
    const count = items.reduce((s, i) => s + i.qty, 0);
    const subtotal = items.reduce((s, i) => s + i.qty * Number(i.price), 0);

    const write = (fn) => setCart((c) => {
      const next = fn(upgrade(c));
      next.order = next.order.filter((id) => next.shops[id] && Object.keys(next.shops[id].items).length);
      for (const id of Object.keys(next.shops)) if (!next.order.includes(Number(id))) delete next.shops[id];
      return next;
    });
    function put(c, shop, product, qty) {
      const id = shop.id;
      const s = c.shops[id] || { id, name: shop.shop_name || shop.name, shop_type: shop.shop_type || null, items: {} };
      const its = { ...s.items };
      if (qty <= 0) delete its[product.id];
      else its[product.id] = { ...line(product), qty };
      return { shops: { ...c.shops, [id]: { ...s, items: its } }, order: c.order.includes(id) ? c.order : [...c.order, id] };
    }
    function setQty(shop, product, qty) {
      if (qty > 0 && !cart.shops[shop.id] && cart.order.length >= MAX_SHOPS) {
        setConflict({ shop, product, qty });
        return;
      }
      write((c) => put(c, shop, product, qty));
    }
    return {
      location, setLocation,
      dept, setDept,
      lang, setLang: (l) => { setLang(l); document.documentElement.lang = l; },
      t: (key) => STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key,
      nameOf: (obj) => (lang === 'te' && obj?.name_te ? obj.name_te : obj?.name),
      cart, shops, items, count, subtotal,
      /** the first shop in the cart (kept for screens that show one name) */
      firstShop: shops[0] || null,
      qtyOf: (shopId, productId) => cart.shops[shopId]?.items?.[productId]?.qty || 0,
      setQty,
      removeShop: (shopId) => write((c) => ({ shops: c.shops, order: c.order.filter((id) => id !== shopId) })),
      clearCart: () => setCart(EMPTY),
      conflict,
      resolveConflict: (replace) => {
        if (replace && conflict) {
          const { shop, product, qty } = conflict;
          setCart(put(EMPTY, shop, product, qty));
        }
        setConflict(null);
      },
    };
  }, [location, setLocation, rawCart, setCart, conflict, lang, setLang, dept]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useStore = () => useContext(Ctx);

/** "?lat=..&lng=.." for API calls */
export const locQuery = (loc) => (loc ? `lat=${loc.lat}&lng=${loc.lng}` : '');
