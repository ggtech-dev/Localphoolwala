import { useState } from 'react';
import { Async, Button, Empty, Input, Modal, Segmented, Switch, useAction, Badge } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { money, perUnit, qtyLabel, ago, gramsText } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

export default function Menu() {
  const data = useData(() => api.get('/shop/catalog'), []);
  const [tab, setTab] = useState('mine');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState(null);
  const [edit, setEdit] = useState(null);
  const [run] = useAction();

  return (
    <Async state={data}>
      {({ products, categories, shop_type: type }) => {
        const fruits = type === 'fruits';
        const word = fruits ? 'fruits' : 'flowers';
        const mine = products.filter((p) => p.listed);
        const base = tab === 'mine' ? mine : products.filter((p) => !p.listed);
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        const rows = base.filter((p) => (!cat || p.category_ids?.includes(cat)) && words.every((w) => `${p.name} ${p.name_te || ''}`.toLowerCase().includes(w)));
        const low = mine.filter((p) => p.is_available && p.stock_qty > 0 && p.stock_qty <= 5).length;
        const out = mine.filter((p) => !p.is_available || p.stock_qty === 0).length;
        const noPhoto = mine.filter((p) => !p.photo_url).length;
        const warned = mine.filter((p) => p.photo_warning);
        return (
          <div className="stack">
            <div className="row between wrap">
              <h1 style={{ margin: 0 }}>Your menu</h1>
              <Segmented value={tab} onChange={setTab} options={[{ value: 'mine', label: `On my menu (${mine.length})` }, { value: 'add', label: '+ Add items' }]} />
            </div>
            {tab === 'mine' && mine.length > 0 && (
              <div className="row wrap small">
                <Badge tone="green">{mine.length - out} selling</Badge>
                {low > 0 && <Badge tone="gold">{low} running low</Badge>}
                {out > 0 && <Badge tone="red">{out} sold out / hidden</Badge>}
                {noPhoto > 0 && <Badge tone="gold">📷 {noPhoto} without your photo</Badge>}
              </div>
            )}
            <div className="search"><Icon name="search" /><input className="input" placeholder={`Search ${word}…`} value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <div className="chips">
              <button className={`chip ${!cat ? 'active' : ''}`} onClick={() => setCat(null)}>All</button>
              {categories.map((c) => <button key={c.id} className={`chip ${cat === c.id ? 'active' : ''}`} onClick={() => setCat(c.id)}>{c.icon} {c.name.replace(/\s*\(.*\)$/, '')}</button>)}
            </div>
            {warned.length > 0 && (
              <div className="alert error">
                <span>⚠️</span>
                <div>
                  <b>The city team asked you to replace {warned.length === 1 ? 'a photo' : `${warned.length} photos`}.</b> {warned.length === 1 ? 'It is' : 'They are'} hidden from customers until you upload a fresh photo.
                  <ul className="warn-list">{warned.map((p) => <li key={p.id}><button type="button" className="link-btn" onClick={() => setEdit(p)}>{p.name}</button> — {p.photo_warning}</li>)}</ul>
                </div>
              </div>
            )}
            {tab === 'mine' && noPhoto > 0 && <div className="alert small"><span>📷</span><div><b>Add a photo of your own {word}.</b> Customers see each shop's real photo when they compare prices, so a fresh, clear photo wins orders. Tap <b>Edit</b> on an item → <b>Take / upload photo</b>.</div></div>}
            {tab === 'add' && <div className="alert small"><span>💡</span><div>{fruits ? 'You are a fruit shop: here are all the fruits on LocalPhoolwala.' : 'You are a flower shop: here are all the flowers on LocalPhoolwala.'} Pick the {word} you sell, set your own price and today’s stock; customers compare prices between shops.</div></div>}
            {rows.length === 0 ? (
              <div className="card"><Empty icon={fruits ? '🍎' : '🌼'} title={tab === 'mine' ? 'No items on your menu yet' : 'No more items to add'} action={tab === 'mine' && <Button className="mt" onClick={() => setTab('add')}>Pick your {word} from the list</Button>} /></div>
            ) : (
              <div className="card pad-0">
                {rows.map((p) => {
                  const off = p.listed && (!p.is_available || p.stock_qty === 0);
                  return (
                    <div key={p.id} className={`menu-row ${off ? 'off' : ''}`}>
                      <div className="thumb-wrap">
                        {p.photo_url || p.image_url ? <img className="thumb" src={p.photo_url || p.image_url} alt="" loading="lazy" /> : <div className="thumb" />}
                        {p.listed && (p.photo_warning ? <span className="thumb-tag warned">Replace photo</span> : p.photo_url ? <span className="thumb-tag mine">Your photo</span> : <span className="thumb-tag">No photo</span>)}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div className="strong ellipsis">{p.name}</div>
                        {p.listed ? (
                          <div className="small"><b>{money(p.price)}</b> <span className="muted">{perUnit(p.unit_label, p.unit_grams)}</span> · {p.stock_qty === 0 ? <span style={{ color: 'var(--red-700)' }}>out of stock</span> : <span className={p.stock_qty <= 5 ? '' : 'muted'} style={p.stock_qty <= 5 ? { color: 'var(--gold-700)', fontWeight: 600 } : undefined}>stock {p.unit_grams ? qtyLabel(p.stock_qty, p.unit_label, p.unit_grams) : p.stock_qty}</span>}{!p.is_available && <> · <span style={{ color: 'var(--red-700)' }}>hidden</span></>}</div>
                        ) : <div className="small muted">{p.unit_grams ? `sold per ${gramsText(p.unit_grams)}` : p.unit_label}{p.suggested_price ? ` · usual price ${money(p.suggested_price)}` : ''}</div>}
                      </div>
                      <div className="row" style={{ gap: '.4rem' }}>
                        {p.listed && <Switch checked={p.is_available && p.stock_qty > 0} disabled={p.stock_qty === 0} onChange={(v) => run(() => api.put(`/shop/catalog/${p.id}`, { price: p.price, stock_qty: p.stock_qty, is_available: v }), v ? 'Now selling' : 'Hidden from customers').then(data.reload)} />}
                        <Button size="sm" variant={p.listed ? 'secondary' : 'soft'} onClick={() => setEdit(p)}>{p.listed ? 'Edit' : 'Add'}</Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <EditItem p={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); data.reload(); }}
              onPhoto={(row) => { setEdit((e) => (e ? { ...e, photo_url: row.photo_url, photo_at: row.photo_at } : e)); data.reload(); }} />
          </div>
        );
      }}
    </Async>
  );
}

function EditItem({ p, onClose, onSaved, onPhoto }) {
  const [f, setF] = useState(null);
  const [run, busy] = useAction();
  if (p && (!f || f.id !== p.id)) setF({ id: p.id, price: p.price ?? p.suggested_price ?? '', stock_qty: p.stock_qty ?? 20, is_available: p.listed ? p.is_available : true });
  if (!p || !f) return null;
  const stockText = p.unit_grams ? ` = ${qtyLabel(Number(f.stock_qty) || 0, p.unit_label, p.unit_grams)}` : '';
  return (
    <Modal open={!!p} title={p.listed ? `Edit ${p.name}` : `Add ${p.name}`} onClose={onClose}
      footer={<>
        {p.listed && <Button variant="danger secondary" onClick={() => window.confirm('Remove this item from your menu?') && run(() => api.del(`/shop/catalog/${p.id}`), 'Removed from menu').then(onSaved)}>Remove</Button>}
        <div className="grow" />
        <Button loading={busy} onClick={() => run(() => api.put(`/shop/catalog/${p.id}`, { price: Number(f.price), stock_qty: Number(f.stock_qty), is_available: f.is_available }), p.listed ? 'Saved' : 'Added to your menu').then(onSaved)}>Save</Button>
      </>}>
      <div className="stack">
        <div className="row">{p.image_url && <img className="thumb lg" src={p.image_url} alt="" />}<div><b>{p.name}</b>{p.name_te && <div className="te muted">{p.name_te}</div>}<div className="small muted">{p.unit_grams ? `Sold in steps of ${gramsText(p.unit_grams)}` : `One unit = ${p.unit_label}`}</div></div></div>
        <div className="form-grid">
          <Input label={`Your price ${perUnit(p.unit_label, p.unit_grams)} (₹)`} type="number" min="1" step="0.5" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })}
            hint={p.suggested_price ? `Usual market price ${money(p.suggested_price)}` : undefined} />
          <Input label={`Stock today (${p.unit_grams ? `${gramsText(p.unit_grams)} packs` : 'units'})`} type="number" min="0" step="1" inputMode="numeric" value={f.stock_qty} onChange={(e) => setF({ ...f, stock_qty: e.target.value })} hint={stockText ? `In weight${stockText}` : 'Goes down by itself with every order'} />
        </div>
        <Switch checked={f.is_available} onChange={(v) => setF({ ...f, is_available: v })} label="Show to customers" />
        {p.listed ? <ItemPhoto p={p} onChanged={onPhoto} /> : <p className="small muted" style={{ margin: 0 }}>📷 After you add this item you can upload your own photo of it.</p>}
      </div>
    </Modal>
  );
}

/** The shop's own photo of this item: customers see it next to this shop's price on the product page. */
function ItemPhoto({ p, onChanged }) {
  const [run, busy] = useAction();
  const pickFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { onChanged(await run(() => api.upload(`/shop/catalog/${p.id}/photo`, file), 'Photo saved — customers now see your photo')); } catch { /* shown */ }
  };
  return (
    <div className="item-photo">
      {p.photo_warning && <div className="item-photo-warn">⚠️ <b>City team:</b> {p.photo_warning}. This photo is hidden from customers — please upload a fresh, clear photo of today's stock.</div>}
      <div className="item-photo-pic">
        {p.photo_url ? <img src={p.photo_url} alt={`Your photo of ${p.name}`} /> : <div className="none"><Icon name="camera" size={26} /><span>No photo yet</span></div>}
      </div>
      <div className="stack" style={{ gap: '.4rem' }}>
        <b>Your photo</b>
        <span className="small muted">{p.photo_url ? `Customers see this photo with your price${p.photo_at ? ` · added ${ago(p.photo_at)}` : ''}. Change it when your stock changes.` : 'Customers see each shop\'s own photo when they compare. Without one they see a sample photo.'}</span>
        <div className="row wrap" style={{ gap: '.4rem' }}>
          <label className={`btn sm ${busy ? 'disabled' : ''}`}>
            <Icon name="camera" size={16} /> {p.photo_url ? 'Change photo' : 'Take / upload photo'}
            <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={pickFile} disabled={busy} aria-label="Upload your photo of this item" />
          </label>
          {p.photo_url && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api.del(`/shop/catalog/${p.id}/photo`), 'Photo removed').then(onChanged).catch(() => {})}>Remove photo</Button>}
        </div>
        <span className="tiny muted">JPG, PNG or WebP, up to 5 MB.</span>
      </div>
    </div>
  );
}
