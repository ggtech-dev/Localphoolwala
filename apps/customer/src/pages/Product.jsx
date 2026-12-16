import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Async, Empty, Segmented, Stars, QtyStepper, Badge } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { money, km, perUnit, qtyLabel, feeRange, ago, gramsText } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { useStore, locQuery } from '../store.jsx';

const SORTS = {
  near: (a, b) => Number(a.distance_km) - Number(b.distance_km),
  cheap: (a, b) => Number(a.price) - Number(b.price) || Number(a.distance_km) - Number(b.distance_km),
  fast: (a, b) => a.eta_minutes - b.eta_minutes,
};

export default function Product() {
  const { id } = useParams();
  const nav = useNavigate();
  const store = useStore();
  const [sort, setSort] = useState('near');
  const [pick, setPick] = useState(null);   // shop whose photo is shown big
  const data = useData(() => api.get(`/public/products/${id}?${locQuery(store.location)}`), [id, store.location?.lat, store.location?.lng]);
  const dept = data.data?.product?.department;
  const { setDept } = store;
  useEffect(() => { if (dept) setDept(dept); }, [dept, setDept]);

  return (
    <Async state={data}>
      {({ product: p, shops, franchise }) => {
        const live = shops.filter((s) => s.accepting && s.in_stock).sort(SORTS[sort]);
        const off = shops.filter((s) => !(s.accepting && s.in_stock));
        const cheapest = live.length ? Math.min(...live.map((s) => Number(s.price))) : null;
        // Inside the product page customers see each SHOP's own photo (flowers differ shop to shop and day to day).
        // The general catalogue photo is only a fallback, clearly marked as a sample.
        const withPhoto = [...live, ...off].filter((s) => s.item_photo_url);
        const shown = withPhoto.find((s) => s.id === pick)
          || [...live].sort(SORTS.cheap).find((s) => s.item_photo_url) || withPhoto[0] || null;
        const lineFor = (s) => ({ ...p, price: s.price, stock_qty: s.stock_qty, image_url: s.item_photo_url || p.image_url });
        return (
          <div className="stack-lg">
            <div className="page-head" style={{ marginBottom: 0 }}>
              <button className="back" onClick={() => nav(-1)} aria-label="Back"><Icon name="back" /></button>
              <div className="grow" />
            </div>
            <div className="product-hero">
              <div className="sticky stack">
                <div className="photo shop-photo">
                  {shown ? <img src={shown.item_photo_url} alt={`${p.name} at ${shown.shop_name}`} /> : p.image_url ? <img src={p.image_url} alt={p.name} /> : null}
                  <div className="photo-cap">
                    {shown
                      ? <><Icon name="store" size={14} /> Real photo from <b>{shown.shop_name}</b>{shown.item_photo_at ? ` · ${ago(shown.item_photo_at)}` : ''}</>
                      : <>Sample photo · shops have not added their own photo yet</>}
                  </div>
                </div>
                {withPhoto.length > 1 && (
                  <div className="shop-photo-strip" role="group" aria-label="Photos from each shop">
                    {withPhoto.map((s) => (
                      <button key={s.id} type="button" className={s.id === shown?.id ? 'on' : ''} onClick={() => setPick(s.id)} aria-label={`Photo from ${s.shop_name}`} aria-pressed={s.id === shown?.id}>
                        <img src={s.item_photo_url} alt="" loading="lazy" />
                        <span className="ellipsis">{s.shop_name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="stack">
                <div>
                  <div className="row wrap" style={{ gap: '.35rem' }}>{(p.categories || []).slice(0, 3).map((c) => <Link key={c.id} to={`/category/${c.slug}`}><Badge tone="brand">{c.name.replace(/\s*\(.*\)$/, '')}</Badge></Link>)}</div>
                  <h1 className="mt-s">{p.name}</h1>
                  {p.department === 'fruits' && <div className="small muted">🍎 Fruits · sold by fruit shops near you</div>}
                  {p.department === 'pooja' && <div className="small muted">🪔 Pooja item · sold by pooja stores near you{p.mrp ? ` · MRP ${money(p.mrp)}` : ''}</div>}
                  {p.name_te && <div className="te muted" style={{ fontSize: '1.05rem' }}>{p.name_te}</div>}
                  <p className="muted mt-s">{p.description}</p>
                  <p className="small strong">Sold {p.unit_grams ? `by weight, in steps of ${gramsText(p.unit_grams)}` : `per ${p.unit_label}`}</p>
                </div>

                <div className="card pad-0">
                  <div style={{ padding: '1rem 1rem .6rem' }} className="stack">
                    <div className="row between wrap">
                      <h2 style={{ margin: 0 }}>{live.length ? `Available at ${live.length} shop${live.length > 1 ? 's' : ''} near you` : 'Shops near you'}</h2>
                      {live.length > 1 && <Segmented value={sort} onChange={setSort} options={[{ value: 'near', label: 'Nearest' }, { value: 'cheap', label: 'Cheapest' }, { value: 'fast', label: 'Fastest' }]} />}
                    </div>
                    {franchise && <p className="muted small" style={{ margin: 0 }}>Delivery {feeRange(franchise.delivery_fee_slabs, franchise.delivery_fee)} per order{franchise.delivery_fee_slabs?.length ? ' (by order size)' : ''} · prices set by each shop</p>}
                  </div>
                  {!franchise && <Empty icon="📍" title="We are not in this area yet">Change the delivery location at the top of the screen.</Empty>}
                  {franchise && !shops.length && <Empty icon={p.department === 'fruits' ? '🍎' : p.department === 'pooja' ? '🪔' : '🥀'} title="No shop near you sells this yet">Try a similar {p.department === 'fruits' ? 'fruit' : p.department === 'pooja' ? 'item' : 'flower'}, or check again later.</Empty>}
                  {live.map((s) => {
                    const qty = store.qtyOf(s.id, p.id);
                    const max = Math.min(p.max_qty, s.stock_qty);
                    return (
                      <div key={s.id} className={`offer-row with-photo ${Number(s.price) === cheapest && live.length > 1 ? 'best' : ''}`}>
                        <ShopThumb s={s} on={s.id === shown?.id} onPick={() => setPick(s.id)} />
                        <Link to={`/shop/${s.id}`} className="stack" style={{ gap: '.2rem', color: 'inherit' }}>
                          <div className="row wrap" style={{ gap: '.4rem' }}>
                            <b>{s.shop_name}</b><Stars value={s.rating} count={s.rating_count} />
                            {Number(s.price) === cheapest && live.length > 1 && <Badge tone="green">Lowest price</Badge>}
                          </div>
                          <div className="meta">
                            <span><Icon name="pin" />{km(s.distance_km)}</span>
                            <span><Icon name="clock" />{s.eta_minutes} min</span>
                            {s.stock_qty <= 5 && <span style={{ color: 'var(--red-700)' }}>Only {s.stock_qty} left</span>}
                          </div>
                          <div><span className="price">{money(s.price)}</span> <span className="muted small">{perUnit(p.unit_label, p.unit_grams)}</span>{p.mrp && Number(p.mrp) > Number(s.price) && <> <s className="mrp">MRP {money(p.mrp)}</s></>}</div>
                        </Link>
                        <div className="stack" style={{ justifyItems: 'end', gap: '.3rem' }}>
                          {qty > 0 ? <QtyStepper value={qty} max={max} onChange={(v) => store.setQty(s, lineFor(s), v)} />
                            : <button className="add-btn" onClick={() => store.setQty(s, lineFor(s), 1)}>ADD</button>}
                          {qty > 0 && p.unit_grams && <span className="tiny muted">{qtyLabel(qty, p.unit_label, p.unit_grams)}</span>}
                        </div>
                      </div>
                    );
                  })}
                  {off.map((s) => (
                    <div key={s.id} className="offer-row out with-photo">
                      <ShopThumb s={s} on={s.id === shown?.id} onPick={() => setPick(s.id)} />
                      <div>
                        <b>{s.shop_name}</b>
                        <div className="meta"><span><Icon name="pin" />{km(s.distance_km)}</span><span>{money(s.price)} {perUnit(p.unit_label, p.unit_grams)}</span></div>
                      </div>
                      <Badge tone="red">{s.accepting ? 'Sold out' : 'Closed'}</Badge>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      }}
    </Async>
  );
}

/** The shop's own photo of this item, next to its price. Tap to see it big. */
function ShopThumb({ s, on, onPick }) {
  if (!s.item_photo_url) return <div className="shop-thumb none" title="This shop has not added a photo yet"><Icon name="camera" size={16} /><span>No photo yet</span></div>;
  return (
    <button type="button" className={`shop-thumb ${on ? 'on' : ''}`} onClick={onPick} aria-label={`See ${s.shop_name}'s photo`}>
      <img src={s.item_photo_url} alt="" loading="lazy" />
    </button>
  );
}
