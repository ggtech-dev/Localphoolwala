import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useLoad, Loading, ErrorMsg, useAction, DeptTabs, useAdmin } from '../core.jsx';
import { inr } from '../format.js';

const UNITS = ['piece', 'stem', 'bunch', 'garland', 'string', 'set', 'basket', 'kg', 'box', 'dozen', 'pack', 'tray', 'metre'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function ProductsPage() {
  const [params, setParams] = useSearchParams();
  const department = params.get('department') === 'fruits' ? 'fruits' : 'flowers';
  const [q, setQ] = useState('');
  const [catId, setCatId] = useState('');
  const cats = useLoad(`/categories?department=${department}`);
  const list = useLoad(`/products?department=${department}${q ? `&q=${encodeURIComponent(q)}` : ''}${catId ? `&category_id=${catId}` : ''}`);
  const { busy, run } = useAction();

  const patch = async (p, body, msg) => {
    if (await run(() => api(`/products/${p.id}`, { method: 'PATCH', body }), msg)) {
      list.setData((rows) => rows.map((r) => (r.id === p.id ? { ...r, ...body } : r)));
    }
  };
  const editPrice = (p) => {
    // Loose flowers (sold by kg from 50 g): the owner types the price per 50 g; we store the price per kg
    const per = Number(p.min_qty);
    const small = p.unit === 'kg' && per < 0.5;
    const label = small ? `${Math.round(per * 1000)} g` : p.unit;
    const current = small ? Math.round(Number(p.price) * per * 100) / 100 : p.price;
    const v = window.prompt(`New price for ${p.name} (₹ per ${label})`, current);
    if (v === null) return;
    const n = Number(v);
    if (!(n >= 0)) return window.alert('Enter a valid price');
    patch(p, { price: small ? Math.round((n / per) * 100) / 100 : n }, small ? `Price updated: ₹${n} per ${label}` : 'Price updated');
  };
  const remove = async (p) => {
    if (!window.confirm(`Delete "${p.name}"? It will disappear from the shop. Past orders keep their records.`)) return;
    if (await run(() => api(`/products/${p.id}`, { method: 'DELETE' }), 'Product deleted')) list.reload();
  };

  return (
    <div>
      <div className="page-head">
        <h1>Products</h1>
        <Link to={`/products/new?department=${department}`} className="btn btn-primary">+ Add {department === 'fruits' ? 'fruit' : 'flower'} product</Link>
      </div>
      <DeptTabs value={department} onChange={(d) => { setCatId(''); setParams({ department: d }); }} />
      {department === 'fruits' && <p className="small muted">Fruits are managed separately — their own stock, prices and reports. Turn the Fruits tab on or off in Settings.</p>}
      <div className="toolbar">
        <input type="search" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
        {cats.data?.length > 0 && (
          <select value={catId} onChange={(e) => setCatId(e.target.value)} aria-label="Category">
            <option value="">All categories</option>
            {cats.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
      </div>
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorMsg error={list.error} /> : (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th /><th>Product</th><th className="num">Price</th><th>Today</th><th>Shown</th><th>In stock</th><th /></tr></thead>
            <tbody>
              {list.data.map((p) => (
                <tr key={p.id} className={!p.is_active ? 'row-muted' : ''}>
                  <td>{p.image_url ? <img src={p.image_url} alt="" className="thumb" /> : <div className="thumb" />}</td>
                  <td>
                    <Link to={`/products/${p.id}`}><strong>{p.name}</strong></Link>
                    <div className="small muted">{p.unit_label || p.unit}{p.is_featured ? ' · ⭐ featured' : ''}{p.is_combo ? ' · combo' : ''}{p.lead_time_hours ? ` · ${p.lead_time_hours}h notice` : ''}</div>
                  </td>
                  <td className="num"><button className="link" onClick={() => editPrice(p)} title="Change price">{p.display_per ? inr(Math.round(Number(p.price) * Number(p.min_qty) * 100) / 100) : inr(p.price)}</button><div className="small muted">{p.display_per ? `/ ${p.display_per} · ${inr(p.price)}/kg` : `/ ${p.unit}`}</div></td>
                  <td className="small">{p.availability.available ? <span className="ok">Available{p.availability.remaining != null ? ` (${p.availability.remaining})` : ''}</span> : <span className="warn">{p.availability.reason}</span>}</td>
                  <td><Toggle checked={p.is_active} disabled={busy} onChange={(v) => patch(p, { is_active: v }, v ? 'Shown in shop' : 'Hidden from shop')} label="Visible in shop" /></td>
                  <td><Toggle checked={p.is_available} disabled={busy} onChange={(v) => patch(p, { is_available: v }, v ? 'Back in stock' : 'Marked sold out')} label="Available (not sold out)" /></td>
                  <td className="nowrap"><Link to={`/products/${p.id}`} className="btn btn-xs btn-ghost">Edit</Link> <button className="btn btn-xs btn-danger-ghost" onClick={() => remove(p)}>Delete</button></td>
                </tr>
              ))}
              {!list.data.length && <tr><td colSpan={7} className="center muted">No products yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function Toggle({ checked, onChange, disabled, label }) {
  return (
    <label className="toggle" title={label}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span />
    </label>
  );
}

const BLANK = {
  department: 'flowers', name: '', name_te: '', slug: '', short_description: '', description: '', contents: '', unit: 'piece', unit_label: '',
  price: '', compare_at_price: '', min_qty: 1, qty_step: 1, max_qty: 50, is_active: true, is_available: true, is_featured: false,
  is_customizable: false, is_combo: false, includes_fruits: false, track_stock: true, default_daily_stock: 20, low_stock_threshold: 5,
  occasion_tags: [], colors: [], available_months: [], lead_time_hours: 0, delivery_note: '', attributes: {}, sort_order: 0,
  category_ids: [], options: [], combo_items: [], substitute_ids: [], images: [],
};

export function ProductEditPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { notify } = useAdmin();
  const isNew = !id;
  const [p, setP] = useState(null);
  const [error, setError] = useState(null);
  const { busy, run } = useAction();

  useEffect(() => {
    if (isNew) setP({ ...BLANK, department: params.get('department') === 'fruits' ? 'fruits' : 'flowers', unit: params.get('department') === 'fruits' ? 'kg' : 'piece' });
    else api(`/products/${id}`).then((d) => setP({ ...d, compare_at_price: d.compare_at_price ?? '', default_daily_stock: d.default_daily_stock ?? '', available_months: d.available_months || [] })).catch((e) => setError(e.message));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const cats = useLoad(p ? `/categories?department=${p.department}` : null, [p?.department]);
  const all = useLoad(p ? `/products?department=${p.department}` : null, [p?.department]);

  if (error) return <ErrorMsg error={error} />;
  if (!p) return <Loading />;

  const set = (k) => (e) => setP((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const toggleIn = (k, v) => setP((s) => ({ ...s, [k]: s[k].includes(v) ? s[k].filter((x) => x !== v) : [...s[k], v] }));

  const save = async (e) => {
    e.preventDefault();
    setError(null);
    const body = {
      ...p,
      price: Number(p.price),
      compare_at_price: p.compare_at_price === '' ? null : Number(p.compare_at_price),
      default_daily_stock: p.default_daily_stock === '' ? null : Number(p.default_daily_stock),
      available_months: p.available_months.length ? p.available_months : null,
      options: p.options.filter((o) => o.group_name && o.name).map((o) => ({ ...o, price_delta: Number(o.price_delta || 0) })),
      combo_items: p.combo_items.filter((c) => c.item_name).map((c) => ({ ...c, value: Number(c.value || 0) })),
    };
    delete body.images;
    try {
      const r = await api(isNew ? '/products' : `/products/${id}`, { method: isNew ? 'POST' : 'PUT', body });
      notify(isNew ? 'Product created — now add photos' : 'Product saved');
      if (isNew) navigate(`/products/${r.id}`, { replace: true });
      else setP((s) => ({ ...s }));
    } catch (err) {
      setError(err.message);
      window.scrollTo(0, 0);
    }
  };

  const upload = async (file, makeMain) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return notify('Image must be 5 MB or smaller', 'error');
    const form = new FormData();
    form.append('image', file);
    form.append('make_main', makeMain ? 'true' : 'false');
    const img = await run(() => api(`/products/${id}/images`, { method: 'POST', form }), 'Photo uploaded');
    if (img) setP((s) => ({ ...s, images: makeMain ? [img, ...s.images] : [...s.images, img] }));
  };
  const removeImage = async (img) => {
    if (!window.confirm('Delete this photo?')) return;
    if (await run(() => api(`/products/${id}/images/${img.id}`, { method: 'DELETE' }), 'Photo deleted')) setP((s) => ({ ...s, images: s.images.filter((x) => x.id !== img.id) }));
  };
  const makeMain = async (img) => {
    if (await run(() => api(`/products/${id}/images/${img.id}/main`, { method: 'POST' }), 'Main photo set')) setP((s) => ({ ...s, images: [img, ...s.images.filter((x) => x.id !== img.id)] }));
  };

  const comboValue = p.combo_items.reduce((s, c) => s + Number(c.value || 0), 0);

  return (
    <form onSubmit={save} className="product-form">
      <div className="page-head">
        <div>
          <Link to={`/products?department=${p.department}`} className="small">← Products</Link>
          <h1>{isNew ? `New ${p.department === 'fruits' ? 'fruit' : 'flower'} product` : p.name}</h1>
        </div>
        <button className="btn btn-primary" disabled={busy}>Save product</button>
      </div>
      <ErrorMsg error={error} />

      <div className="two-col">
        <div className="stack">
          <section className="card pad">
            <h2>Basics</h2>
            <div className="form-grid">
              <label className="field"><span>Department</span>
                <select value={p.department} onChange={(e) => setP((s) => ({ ...s, department: e.target.value, category_ids: [], substitute_ids: [] }))} disabled={!isNew}>
                  <option value="flowers">Flowers</option><option value="fruits">Fruits</option>
                </select>
              </label>
              <label className="field"><span>Display order</span><input type="number" value={p.sort_order} onChange={set('sort_order')} /></label>
              <label className="field span-2"><span>Name (English) *</span><input value={p.name} onChange={set('name')} required maxLength={120} /></label>
              <label className="field span-2"><span>Name (Telugu)</span><input value={p.name_te || ''} onChange={set('name_te')} maxLength={120} lang="te" /></label>
              <label className="field span-2"><span>Short line (shown under the name)</span><input value={p.short_description || ''} onChange={set('short_description')} maxLength={200} /></label>
              <label className="field span-2"><span>What’s included</span><textarea rows={2} value={p.contents || ''} onChange={set('contents')} maxLength={2000} /></label>
              <label className="field span-2"><span>Description</span><textarea rows={3} value={p.description || ''} onChange={set('description')} maxLength={4000} /></label>
            </div>
          </section>

          <section className="card pad">
            <h2>Price & unit</h2>
            <div className="form-grid three">
              <label className="field">
                <span>Price (₹{p.unit === 'kg' ? ' per kg' : ''}) *</span>
                <input type="number" step="0.01" min="0" value={p.price} onChange={set('price')} required />
                {p.unit === 'kg' && Number(p.min_qty) < 0.5 && Number(p.price) > 0 && (
                  <small className="muted">Customers see {inr(Math.round(Number(p.price) * Number(p.min_qty) * 100) / 100)} per {Math.round(Number(p.min_qty) * 1000)} g</small>
                )}
              </label>
              <label className="field"><span>Was (₹, optional)</span><input type="number" step="0.01" min="0" value={p.compare_at_price} onChange={set('compare_at_price')} /></label>
              <label className="field"><span>Selling unit</span><select value={p.unit} onChange={set('unit')}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
              <label className="field span-3"><span>Size / quantity label</span><input value={p.unit_label || ''} onChange={set('unit_label')} placeholder="e.g. 12 stems · approx. 1.2 m (1 mura) · 5–6 pieces" /></label>
              <label className="field"><span>Minimum qty</span><input type="number" step="0.05" min="0.05" value={p.min_qty} onChange={set('min_qty')} /></label>
              <label className="field"><span>Qty step</span><input type="number" step="0.05" min="0.05" value={p.qty_step} onChange={set('qty_step')} /></label>
              <label className="field"><span>Maximum qty</span><input type="number" step="1" min="1" value={p.max_qty} onChange={set('max_qty')} /></label>
            </div>
          </section>

          <section className="card pad">
            <h2>Customer choices <small className="muted">(size, wrapping, colour…)</small></h2>
            <p className="small muted">Each group is a single choice. Price change is added to the base price.</p>
            {p.options.map((o, i) => (
              <div key={i} className="row-gap option-row">
                <input placeholder="Group (e.g. Size)" value={o.group_name} onChange={(e) => setP((s) => ({ ...s, options: s.options.map((x, j) => (j === i ? { ...x, group_name: e.target.value } : x)) }))} />
                <input placeholder="Choice (e.g. Large)" value={o.name} onChange={(e) => setP((s) => ({ ...s, options: s.options.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) }))} />
                <input type="number" step="1" className="w-90" placeholder="± ₹" value={o.price_delta} onChange={(e) => setP((s) => ({ ...s, options: s.options.map((x, j) => (j === i ? { ...x, price_delta: e.target.value } : x)) }))} />
                <label className="check"><input type="checkbox" checked={o.is_default} onChange={(e) => setP((s) => ({ ...s, options: s.options.map((x, j) => (j === i ? { ...x, is_default: e.target.checked } : x)) }))} /> default</label>
                <button type="button" className="icon-btn" onClick={() => setP((s) => ({ ...s, options: s.options.filter((_, j) => j !== i) }))} aria-label="Remove">✕</button>
              </div>
            ))}
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setP((s) => ({ ...s, is_customizable: true, options: [...s.options, { group_name: s.options.at(-1)?.group_name || 'Size', name: '', price_delta: 0, is_default: false }] }))}>+ Add choice</button>
          </section>

          <section className="card pad">
            <h2>Combo / basket contents</h2>
            <label className="check"><input type="checkbox" checked={p.is_combo} onChange={set('is_combo')} /> This is a combo or basket (show each item and the bundle discount)</label>
            {p.department === 'flowers' && <label className="check"><input type="checkbox" checked={p.includes_fruits} onChange={set('includes_fruits')} /> Contains fruits (hidden while the Fruits feature is off)</label>}
            {p.is_combo && (
              <>
                {p.combo_items.map((c, i) => (
                  <div key={i} className="row-gap option-row">
                    <input placeholder="Item" value={c.item_name} onChange={(e) => setP((s) => ({ ...s, combo_items: s.combo_items.map((x, j) => (j === i ? { ...x, item_name: e.target.value } : x)) }))} />
                    <input placeholder="Qty (e.g. 6 pcs)" value={c.quantity_label || ''} onChange={(e) => setP((s) => ({ ...s, combo_items: s.combo_items.map((x, j) => (j === i ? { ...x, quantity_label: e.target.value } : x)) }))} />
                    <input type="number" className="w-90" placeholder="Value ₹" value={c.value} onChange={(e) => setP((s) => ({ ...s, combo_items: s.combo_items.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) }))} />
                    <button type="button" className="icon-btn" onClick={() => setP((s) => ({ ...s, combo_items: s.combo_items.filter((_, j) => j !== i) }))} aria-label="Remove">✕</button>
                  </div>
                ))}
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setP((s) => ({ ...s, combo_items: [...s.combo_items, { item_name: '', quantity_label: '', value: 0 }] }))}>+ Add item</button>
                <p className="small">Items value {inr(comboValue)} · price {inr(p.price || 0)} · <strong>{comboValue - Number(p.price || 0) > 0 ? `customer saves ${inr(comboValue - Number(p.price || 0))}` : 'no bundle discount'}</strong></p>
              </>
            )}
          </section>
        </div>

        <div className="stack">
          <section className="card pad">
            <h2>Photos</h2>
            {isNew ? <p className="muted small">Save the product first, then add photos.</p> : (
              <>
                <div className="img-grid">
                  {p.images.map((img, i) => (
                    <div key={img.id} className="img-tile">
                      <img src={img.url} alt={img.alt || ''} />
                      {i === 0 ? <span className="badge">Main</span> : <button type="button" className="btn btn-xs btn-light" onClick={() => makeMain(img)}>Make main</button>}
                      <button type="button" className="icon-btn img-del" onClick={() => removeImage(img)} aria-label="Delete photo">✕</button>
                    </div>
                  ))}
                </div>
                <label className="btn btn-sm btn-ghost file-btn">📷 Upload photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { upload(e.target.files?.[0], p.images.length === 0); e.target.value = ''; }} hidden /></label>
                <p className="small muted">JPG, PNG or WEBP, up to 5 MB. Square photos look best.</p>
              </>
            )}
          </section>

          <section className="card pad">
            <h2>Visibility & stock</h2>
            <label className="check"><input type="checkbox" checked={p.is_active} onChange={set('is_active')} /> Visible in shop</label>
            <label className="check"><input type="checkbox" checked={p.is_available} onChange={set('is_available')} /> Available (untick = sold out)</label>
            <label className="check"><input type="checkbox" checked={p.is_featured} onChange={set('is_featured')} /> ⭐ Featured on home page</label>
            <label className="check"><input type="checkbox" checked={p.track_stock} onChange={set('track_stock')} /> Track daily stock</label>
            {p.track_stock && (
              <div className="form-grid">
                <label className="field"><span>Default stock per day</span><input type="number" min="0" step="0.25" value={p.default_daily_stock} onChange={set('default_daily_stock')} /></label>
                <label className="field"><span>Low-stock alert at</span><input type="number" min="0" step="0.25" value={p.low_stock_threshold} onChange={set('low_stock_threshold')} /></label>
              </div>
            )}
            <p className="small muted">Set exact stock for a date in “Stock by date”.</p>
            <label className="field"><span>Notice needed (hours)</span><input type="number" min="0" max="720" value={p.lead_time_hours} onChange={set('lead_time_hours')} /></label>
            <label className="field"><span>Delivery note</span><input value={p.delivery_note || ''} onChange={set('delivery_note')} maxLength={300} placeholder="e.g. Best delivered in the morning" /></label>
            <fieldset className="months">
              <legend className="small">Season (leave empty for all year)</legend>
              {MONTHS.map((m, i) => (
                <label key={m} className={`mchip ${p.available_months.includes(i + 1) ? 'on' : ''}`}>
                  <input type="checkbox" checked={p.available_months.includes(i + 1)} onChange={() => toggleIn('available_months', i + 1)} />{m}
                </label>
              ))}
            </fieldset>
          </section>

          {cats.data?.length > 0 && (
            <section className="card pad">
              <h2>Categories</h2>
              <p className="small muted">A product can be in several categories — no duplicates needed.</p>
              <div className="check-grid">
                {cats.data.map((c) => <label key={c.id} className="check"><input type="checkbox" checked={p.category_ids.includes(c.id)} onChange={() => toggleIn('category_ids', c.id)} /> {c.icon} {c.name}</label>)}
              </div>
            </section>
          )}

          <section className="card pad">
            <h2>Tags & colours</h2>
            <TagInput label="Occasion tags (birthday, pooja, sankranti…)" value={p.occasion_tags} onChange={(v) => setP((s) => ({ ...s, occasion_tags: v }))} />
            {p.department === 'flowers' && <TagInput label="Colours" value={p.colors} onChange={(v) => setP((s) => ({ ...s, colors: v }))} />}
            {p.department === 'fruits' && (
              <div className="form-grid">
                {['grade', 'ripeness', 'size'].map((k) => (
                  <label key={k} className="field"><span className="cap">{k}</span><input value={p.attributes?.[k] || ''} onChange={(e) => setP((s) => ({ ...s, attributes: Object.fromEntries(Object.entries({ ...s.attributes, [k]: e.target.value }).filter(([, v]) => v)) }))} /></label>
                ))}
              </div>
            )}
          </section>

          <section className="card pad">
            <h2>Similar substitutes</h2>
            <p className="small muted">Suggested to customers when this item is unavailable. Never applied without permission.</p>
            <div className="check-grid scroll">
              {(all.data || []).filter((x) => x.id !== Number(id)).map((x) => (
                <label key={x.id} className="check"><input type="checkbox" checked={p.substitute_ids.includes(x.id)} onChange={() => toggleIn('substitute_ids', x.id)} /> {x.name}</label>
              ))}
            </div>
          </section>
        </div>
      </div>
      <div className="sticky-save"><button className="btn btn-primary" disabled={busy}>Save product</button></div>
    </form>
  );
}

function TagInput({ label, value, onChange }) {
  const [text, setText] = useState('');
  const add = () => {
    const parts = text.split(',').map((t) => t.trim().toLowerCase().replace(/\s+/g, '-')).filter(Boolean);
    if (parts.length) onChange([...new Set([...value, ...parts])]);
    setText('');
  };
  return (
    <div className="field">
      <span>{label}</span>
      <div className="tag-input">
        {value.map((t) => <span key={t} className="tag">{t} <button type="button" onClick={() => onChange(value.filter((x) => x !== t))} aria-label={`Remove ${t}`}>×</button></span>)}
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }} onBlur={add} placeholder="type and press Enter" />
      </div>
    </div>
  );
}
