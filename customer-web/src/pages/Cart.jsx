import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../store.jsx';
import { Empty, ErrorBox, QtyStepper, ProductImage, Spinner, toCartLine } from '../components.jsx';
import { inr } from '../format.js';

/** Re-prices the cart on the server whenever it changes (prices are never trusted from the browser). */
export function useCartQuote(extra = {}) {
  const { cart, config } = useApp();
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const body = JSON.stringify({
    items: cart.map((i) => ({ product_id: i.product_id, quantity: i.quantity, options: i.options })),
    date: extra.date || config?.today,
    pincode: extra.pincode && /^\d{6}$/.test(extra.pincode) ? extra.pincode : undefined,
    delivery_type: extra.delivery_type,
  });
  useEffect(() => {
    if (!config) return undefined;
    const ctrl = new AbortController();
    setLoading(true);
    const tm = setTimeout(() => {
      api('/cart/quote', { method: 'POST', body: JSON.parse(body), signal: ctrl.signal })
        .then((q) => { setQuote(q); setError(null); })
        .catch((e) => e.name !== 'AbortError' && setError(e.message))
        .finally(() => setLoading(false));
    }, 250);
    return () => { clearTimeout(tm); ctrl.abort(); };
  }, [body, config]);
  return { quote, error, loading };
}

export default function CartPage() {
  const { cart, updateQty, removeFromCart, addToCart, t, nameOf, notify } = useApp();
  const navigate = useNavigate();
  const { quote, error, loading } = useCartQuote();

  if (!cart.length) {
    return (
      <div className="container page">
        <Empty icon="🛒" title="Your cart is empty">
          <p className="muted">Start with what you need flowers for.</p>
          <Link to="/" className="btn btn-primary">Browse flowers</Link>
        </Empty>
      </div>
    );
  }

  const lineFor = (item) => quote?.lines.find((l) => l.product_id === item.product_id && JSON.stringify(Object.fromEntries(l.options.map((o) => [o.group, o.option_id]))) === JSON.stringify(Object.fromEntries(Object.keys(item.options || {}).sort().map((k) => [k, item.options[k]]))))
    || quote?.lines.find((l) => l.product_id === item.product_id);
  const problemsFor = (item) => (quote?.problems || []).filter((p) => p.product_id === item.product_id);
  const blocking = (quote?.problems || []).length > 0;

  const replace = (item, sub) => {
    removeFromCart(item.key);
    addToCart(toCartLine(sub, sub.min_qty, {}, [], sub.price));
    notify(`Replaced with ${sub.name}`);
  };

  return (
    <div className="container page">
      <h1>{t('cart')}</h1>
      <div className="cart-layout">
        <div className="stack">
          {cart.map((item) => {
            const line = lineFor(item);
            const problems = problemsFor(item);
            return (
              <div key={item.key} className={`card cart-item ${problems.length ? 'has-problem' : ''}`}>
                <Link to={`/p/${item.slug}`} className="cart-thumb"><ProductImage src={item.image_url} alt={item.name} /></Link>
                <div className="cart-main">
                  <div className="cart-top">
                    <Link to={`/p/${item.slug}`} className="cart-name">{nameOf(item)}</Link>
                    <button className="link danger small" onClick={() => removeFromCart(item.key)}>Remove</button>
                  </div>
                  <p className="muted small">
                    {item.department === 'fruits' ? '🍎 Fruits · ' : ''}{item.unit_label}
                    {item.option_labels?.length ? ` · ${item.option_labels.join(' · ')}` : ''}
                  </p>
                  <div className="cart-bottom">
                    <QtyStepper size="sm" value={Number(item.quantity)} min={item.min_qty || 1} step={item.qty_step || 1} max={item.max_qty || 50} unit={item.unit} onChange={(q) => updateQty(item.key, q)} />
                    <strong>{line ? inr(line.line_total) : '…'}</strong>
                  </div>
                  {line && Number(line.unit_price) !== Number(item.unit_price) && <p className="small warn-text">Price updated to {inr(line.unit_price)} each.</p>}
                  {problems.map((pr, i) => (
                    <div key={i} className="alert alert-warn small">
                      <span>{pr.message}</span>
                      {pr.substitutes?.length > 0 && (
                        <div className="subs">
                          <span>Similar option{pr.substitutes.length > 1 ? 's' : ''}:</span>
                          {pr.substitutes.slice(0, 3).map((s) => (
                            <button key={s.id} className="btn btn-sm btn-outline" onClick={() => replace(item, s)}>Use {s.name} ({inr(s.price)})</button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <aside className="card pad summary">
          <h2 className="h3">Order summary</h2>
          {error && <ErrorBox message={error} />}
          {!quote && loading ? <Spinner label="Updating prices…" /> : (
            <>
              <div className="sum-row"><span>{t('subtotal')}</span><strong>{inr(quote?.subtotal)}</strong></div>
              <div className="sum-row muted small"><span>{t('delivery_fee')}</span><span>Calculated at checkout</span></div>
              {quote?.max_lead_hours > 0 && <p className="small muted">⏱️ Some items need {quote.max_lead_hours} hours notice.</p>}
            </>
          )}
          {blocking && <p className="small warn-text">Please remove or replace unavailable items to continue.</p>}
          <button className="btn btn-primary btn-block" disabled={blocking || !quote} onClick={() => navigate('/checkout')}>{t('checkout')} →</button>
          <Link to="/" className="btn btn-ghost btn-block">Continue shopping</Link>
        </aside>
      </div>
    </div>
  );
}
