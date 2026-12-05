import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../store.jsx';
import { useFetch, Spinner, Empty, QtyStepper, WeightPicker, ProductImage, Steps, ProductCard, toCartLine, AvailabilityBadge } from '../components.jsx';
import { inr, unitName, qtyText } from '../format.js';

export default function ProductPage() {
  const { slug } = useParams();
  const { data, loading, error } = useFetch(`/products/${slug}`);
  if (loading) return <div className="container page"><Spinner /></div>;
  if (error || !data) return <div className="container page"><Empty title="Product not available">{error} <Link to="/" className="btn btn-primary">Back to shop</Link></Empty></div>;
  return <ProductView key={data.product.id} p={data.product} />;
}

function ProductView({ p }) {
  const { addToCart, notify, nameOf, t } = useApp();
  const navigate = useNavigate();
  // Sold by weight: starts at the smallest weight (50 g for loose flowers)
  const byWeight = p.unit === 'kg';
  const [qty, setQty] = useState(() => Number(p.min_qty));
  const [imgIdx, setImgIdx] = useState(0);
  const [choices, setChoices] = useState(() =>
    Object.fromEntries(p.option_groups.map((g) => [g.group, (g.choices.find((c) => c.is_default) || g.choices[0]).id])),
  );

  useEffect(() => {
    document.title = `${p.name} — LocalPhoolwala`;
  }, [p.name]);

  // Live price: base + chosen option deltas, × quantity
  const unitPrice = useMemo(() => {
    let v = Number(p.price);
    for (const g of p.option_groups) {
      const c = g.choices.find((x) => x.id === choices[g.group]);
      if (c) v += Number(c.price_delta);
    }
    return Math.max(0, v);
  }, [p, choices]);
  const total = Math.round(unitPrice * qty * 100) / 100;
  const optionLabels = p.option_groups.map((g) => g.choices.find((c) => c.id === choices[g.group])?.name).filter(Boolean);

  const comboValue = p.combo_items.reduce((s, i) => s + Number(i.value), 0);
  const saving = comboValue - Number(p.price);
  const available = p.availability.available;
  const images = p.images.length ? p.images : [{ url: p.image_url, alt: p.name }];

  const add = (go) => {
    addToCart(toCartLine(p, qty, choices, optionLabels, unitPrice.toFixed(2)));
    if (go) navigate('/cart');
    else notify(`${p.name} added to cart`);
  };

  return (
    <div className="container page product-page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to={p.department === 'fruits' ? '/fruits' : '/flowers'}>{p.department === 'fruits' ? 'Fruits' : 'Flowers'}</Link>
        {p.categories[0] && <> › <Link to={`/flowers/${p.categories[0].slug}`}>{nameOf(p.categories[0])}</Link></>}
      </nav>
      <Steps current={2} />

      <div className="product-layout">
        <div className="gallery">
          <ProductImage src={images[imgIdx]?.url} alt={images[imgIdx]?.alt || p.name} className="gallery-main" />
          {images.length > 1 && (
            <div className="thumbs">
              {images.map((im, i) => (
                <button key={im.id || i} className={i === imgIdx ? 'on' : ''} onClick={() => setImgIdx(i)} aria-label={`Photo ${i + 1}`}>
                  <img src={im.url} alt="" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="product-info">
          {p.is_combo && <span className="badge badge-combo">{p.includes_fruits ? 'Flowers + Fruits combo' : 'Combo pack'}</span>}
          <h1>{nameOf(p)}</h1>
          {p.name_te && nameOf(p) !== p.name_te && <p className="te-name">{p.name_te}</p>}
          <div className="price-big">
            {p.availability.price_pending ? <strong className="muted">Price coming soon</strong> : p.display_per && !p.option_groups.length ? (
              <><strong>{inr(p.display_price)}</strong> <span className="muted">/ {p.display_per} · {inr(unitPrice)} per kg</span></>
            ) : (
              <><strong>{inr(unitPrice)}</strong> <span className="muted">/ {unitName(p.unit)}{p.unit_label ? ` · ${p.unit_label}` : ''}</span></>
            )}
            {p.compare_at_price && Number(p.compare_at_price) > Number(p.price) && <s className="mrp">{inr(p.compare_at_price)}</s>}
          </div>
          {p.short_description && <p>{p.short_description}</p>}
          <AvailabilityBadge availability={p.availability} />

          {p.option_groups.map((g) => (
            <fieldset key={g.group} className="option-group">
              <legend>{g.group}</legend>
              <div className="option-chips">
                {g.choices.map((c) => (
                  <label key={c.id} className={`option-chip ${choices[g.group] === c.id ? 'on' : ''}`}>
                    <input type="radio" name={g.group} checked={choices[g.group] === c.id} onChange={() => setChoices((s) => ({ ...s, [g.group]: c.id }))} />
                    <span>{c.name}</span>
                    {Number(c.price_delta) !== 0 && <small>{Number(c.price_delta) > 0 ? '+' : '−'}{inr(Math.abs(c.price_delta))}</small>}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}

          {p.combo_items.length > 0 && (
            <div className="combo card">
              <h3 className="h4">What’s inside</h3>
              <table className="combo-table">
                <tbody>
                  {p.combo_items.map((ci) => (
                    <tr key={ci.item_name}><td>{ci.item_name}</td><td className="muted">{ci.quantity_label}</td><td className="num">{inr(ci.value)}</td></tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><td colSpan={2}>Value of items</td><td className="num">{inr(comboValue)}</td></tr>
                  {saving > 0 && <tr className="saving"><td colSpan={2}>Bundle discount</td><td className="num">−{inr(saving)}</td></tr>}
                  <tr><th colSpan={2}>You pay</th><th className="num">{inr(p.price)}</th></tr>
                </tfoot>
              </table>
            </div>
          )}

          {available ? (
            <div className="buy-box card">
              {byWeight ? (
                <>
                  <WeightPicker value={qty} min={p.min_qty} step={p.qty_step} max={p.max_qty} unitPrice={unitPrice} priced={p.option_groups.length ? null : p.weight_choices} onChange={setQty} />
                  <div className="buy-row">
                    <span className="muted">Selected: <strong className="ink">{qtyText(qty, 'kg')}</strong></span>
                    <div className="buy-total" aria-live="polite"><span className="muted small">{t('total')}</span><strong>{inr(total)}</strong></div>
                  </div>
                </>
              ) : (
                <div className="buy-row">
                  <QtyStepper value={qty} min={p.min_qty} step={p.qty_step} max={p.max_qty} unit={p.unit} onChange={setQty} />
                  <div className="buy-total" aria-live="polite"><span className="muted small">{t('total')}</span><strong>{inr(total)}</strong></div>
                </div>
              )}
              {optionLabels.length > 0 && <p className="muted small">Your choice: {optionLabels.join(' · ')}</p>}
              <div className="buy-actions">
                <button className="btn btn-outline" onClick={() => add(false)}>{t('add_to_cart')}</button>
                <button className="btn btn-primary" onClick={() => add(true)}>{t('buy_now')}</button>
              </div>
            </div>
          ) : (
            <div className="alert alert-warn">
              {p.availability.price_pending ? 'We are updating the price of this item — please check back soon, or ask us on WhatsApp.' : <>
              {p.availability.out_of_season ? 'This item is out of season right now.' : 'This item is sold out for today.'}{' '}
              {p.substitutes.length > 0 ? 'Try one of these similar options:' : 'Please check again tomorrow.'}</>}
            </div>
          )}

          <div className="info-list">
            {p.contents && <p><strong>Includes:</strong> {p.contents}</p>}
            {p.description && <p>{p.description}</p>}
            {Object.entries(p.attributes || {}).map(([k, v]) => <p key={k}><strong className="cap">{k}:</strong> {v}</p>)}
            {p.lead_time_hours > 0 && <p>⏱️ Needs <strong>{p.lead_time_hours} hours</strong> notice — earlier slots will be hidden at checkout.</p>}
            {p.delivery_note && <p>🚚 {p.delivery_note}</p>}
          </div>
        </div>
      </div>

      {p.substitutes.length > 0 && (
        <section className="section">
          <h2 className="section-title">Similar options</h2>
          <div className="grid products-grid">{p.substitutes.map((s) => <ProductCard key={s.id} p={s} />)}</div>
        </section>
      )}

      {available && (
        <div className="sticky-buy show-mobile">
          <div><span className="muted small">{t('total')}{byWeight ? ` · ${qtyText(qty, 'kg')}` : ''}</span> <strong>{inr(total)}</strong></div>
          <button className="btn btn-primary" onClick={() => add(true)}>{t('buy_now')}</button>
        </div>
      )}
    </div>
  );
}
