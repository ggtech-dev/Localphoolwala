import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Async, Stars, QtyStepper, Badge } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { money, km, perUnit, qtyLabel, feeRange } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { useStore, locQuery } from '../store.jsx';

export default function Shop() {
  const { id } = useParams();
  const nav = useNavigate();
  const store = useStore();
  const [cat, setCat] = useState(null);
  const data = useData(() => Promise.all([
    api.get(`/public/shops/${id}?${locQuery(store.location)}`),
    api.get('/public/catalog'),
  ]), [id, store.location?.lat]);
  const type = data.data?.[0]?.shop?.shop_type;
  const { setDept } = store;
  useEffect(() => { if (type) setDept(type); }, [type, setDept]);

  return (
    <Async state={data}>
      {([{ shop: s, menu }, catalog]) => {
        const cats = catalog.categories.filter((c) => menu.some((m) => m.category_ids?.includes(c.id)));
        const list = cat ? menu.filter((m) => m.category_ids?.includes(cat)) : menu;
        const canOrder = s.accepting && s.delivers_here !== false;
        return (
          <div className="stack">
            <div className="page-head" style={{ marginBottom: 0 }}>
              <button className="back" onClick={() => nav(-1)} aria-label="Back"><Icon name="back" /></button>
            </div>
            <div className="shop-banner">
              <div className="shop-cover" style={{ width: 84, height: 84 }}>{s.photo_url ? <img src={s.photo_url} alt="" /> : s.shop_type === 'fruits' ? '🍎' : s.shop_type === 'pooja' ? '🪔' : '💐'}</div>
              <div className="grow stack" style={{ gap: '.25rem' }}>
                <div className="row wrap"><h1 style={{ margin: 0, fontSize: '1.3rem' }}>{s.shop_name}</h1><Badge tone={s.shop_type === 'fruits' ? 'green' : s.shop_type === 'pooja' ? 'gold' : 'brand'}>{s.shop_type === 'fruits' ? '🍎 Fruit shop' : s.shop_type === 'pooja' ? '🪔 Pooja store' : '🌸 Flower shop'}</Badge><Stars value={s.rating} count={s.rating_count} /></div>
                <div className="muted small">{s.address_line}{s.landmark ? `, ${s.landmark}` : ''}</div>
                <div className="meta">
                  {s.accepting ? <Badge tone="green" dot>Open now</Badge> : <Badge tone="red" dot>Closed</Badge>}
                  {s.distance_km != null && <span><Icon name="pin" />{km(s.distance_km)}</span>}
                  {s.eta_minutes && <span><Icon name="clock" />{s.eta_minutes} min</span>}
                  <span><Icon name="bike" />Delivery {feeRange(s.delivery_fee_slabs, s.delivery_fee)}</span>
                </div>
              </div>
            </div>
            {s.delivers_here === false && <div className="alert warn"><span>📍</span><div>This shop does not deliver to your selected location ({km(s.distance_km)} away). Choose a shop closer to you.</div></div>}
            {!s.accepting && <div className="alert"><span>🕒</span><div>The shop is closed right now. Hours: {s.opens_at?.slice(0, 5)} – {s.closes_at?.slice(0, 5)}.</div></div>}

            {cats.length > 1 && (
              <div className="chips">
                <button className={`chip ${!cat ? 'active' : ''}`} onClick={() => setCat(null)}>All ({menu.length})</button>
                {cats.map((c) => <button key={c.id} className={`chip ${cat === c.id ? 'active' : ''}`} onClick={() => setCat(c.id)}>{c.icon} {c.name.replace(/\s*\(.*\)$/, '')}</button>)}
              </div>
            )}

            <div className="card">
              {list.map((m) => {
                const qty = store.qtyOf(s.id, m.id);
                return (
                  <div key={m.id} className="menu-item">
                    <div className="stack" style={{ gap: '.2rem' }}>
                      <b>{m.name}</b>
                      {m.name_te && <span className="te muted small">{m.name_te}</span>}
                      <div><span className="strong" style={{ fontFamily: 'var(--font-display)' }}>{money(m.price)}</span> <span className="muted small">{perUnit(m.unit_label, m.unit_grams)}</span>{m.mrp && Number(m.mrp) > Number(m.price) && <> <s className="mrp">MRP {money(m.mrp)}</s></>}</div>
                      {m.description?.startsWith('Includes:') && <span className="tiny muted kit-line">{m.description}</span>}
                      {!m.in_stock ? <span className="small" style={{ color: 'var(--red-700)' }}>Sold out today</span> : m.stock_qty <= 5 ? <span className="small" style={{ color: 'var(--gold-700)' }}>Only {m.stock_qty} left</span> : null}
                      {qty > 0 && m.unit_grams && <span className="tiny muted">In cart: {qtyLabel(qty, m.unit_label, m.unit_grams)}</span>}
                    </div>
                    <div>
                      <div className="pic">{m.image_url && <img src={m.image_url} alt="" loading="lazy" />}</div>
                      <div className="add-wrap">
                        {qty > 0 ? <QtyStepper value={qty} max={Math.min(m.max_qty, m.stock_qty)} onChange={(v) => store.setQty(s, m, v)} />
                          : <button className="add-btn" disabled={!m.in_stock || !canOrder} onClick={() => store.setQty(s, m, 1)}>ADD</button>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      }}
    </Async>
  );
}
