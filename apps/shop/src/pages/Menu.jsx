import { useState } from 'react';
import { Async, Button, Empty, Input, Modal, Segmented, Select, Switch, Textarea, useAction, Badge } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { money, perUnit, qtyLabel, ago, gramsText } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { useT, tr, getLang } from '@phoolwala/shared/i18n.jsx';

/** In Telugu, the Telugu name first (the English name stays underneath where there is room) */
const nm = (x) => (getLang() === 'te' && x.name_te ? x.name_te : x.name);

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
        const pooja = type === 'pooja';
        const word = fruits ? tr('fruits') : pooja ? tr('pooja items') : tr('flowers');
        const mine = products.filter((p) => p.listed);
        const base = tab === 'mine' ? mine : products.filter((p) => !p.listed);
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        const rows = base.filter((p) => (!cat || p.category_ids?.includes(cat)) && words.every((w) => `${p.name} ${p.name_te || ''}`.toLowerCase().includes(w)));
        const low = 0;   // stock no longer hides items
        const out = mine.filter((p) => !p.is_available).length;
        const noPhoto = mine.filter((p) => !p.photo_url).length;
        const waiting = mine.filter((p) => p.review_status === 'pending' || p.photo_status === 'pending').length;
        const turnedDown = mine.filter((p) => p.review_status === 'rejected').length;
        const warned = mine.filter((p) => p.photo_warning);
        return (
          <div className="stack">
            <div className="row between wrap">
              <h1 style={{ margin: 0 }}>{tr('Your menu')}</h1>
              <Segmented value={tab} onChange={setTab} options={[{ value: 'mine', label: pooja ? `${tr('My menu')} (${mine.length})` : `${tr('On my menu')} (${mine.length})` }, { value: 'add', label: pooja ? `+ ${tr('Add')}` : `+ ${tr('Add items')}` }, { value: 'ask', label: tr('New item request') }]} />
            </div>
            {tab === 'ask' ? <ItemRequests categories={categories} onApproved={data.reload} /> : <>
            {tab === 'mine' && mine.length > 0 && (
              <div className="row wrap small">
                <Badge tone="green">{tr('{n} selling', { n: mine.filter((p) => p.review_status === 'approved' && p.is_available).length })}</Badge>
                {waiting > 0 && <Badge tone="gold">⏳ {tr('{n} waiting for approval', { n: waiting })}</Badge>}
                {turnedDown > 0 && <Badge tone="red">{tr('{n} not approved', { n: turnedDown })}</Badge>}
                {low > 0 && <Badge tone="gold">{tr('{n} running low', { n: low })}</Badge>}
                {out > 0 && <Badge tone="red">{tr('{n} sold out / hidden', { n: out })}</Badge>}
                {noPhoto > 0 && <Badge tone="gold">📷 {tr('{n} without your photo', { n: noPhoto })}</Badge>}
              </div>
            )}
            <div className="search"><Icon name="search" /><input className="input" placeholder={tr('Search {what}…', { what: word })} value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <div className="chips">
              <button className={`chip ${!cat ? 'active' : ''}`} onClick={() => setCat(null)}>{tr('All')}</button>
              {categories.map((c) => <button key={c.id} className={`chip ${cat === c.id ? 'active' : ''}`} onClick={() => setCat(c.id)}>{c.icon} {nm(c).replace(/\s*\(.*\)$/, '')}</button>)}
            </div>
            {warned.length > 0 && (
              <div className="alert error">
                <span>⚠️</span>
                <div>
                  <b>{warned.length === 1 ? tr('The city team asked you to replace a photo.') : tr('The city team asked you to replace {n} photos.', { n: warned.length })}</b> {tr('Hidden from customers until you upload a fresh photo.')}
                  <ul className="warn-list">{warned.map((p) => <li key={p.id}><button type="button" className="link-btn" onClick={() => setEdit(p)}>{p.name}</button> — {p.photo_warning}</li>)}</ul>
                </div>
              </div>
            )}
            {tab === 'mine' && noPhoto > 0 && <div className="alert small"><span>📷</span><div><b>{tr('Add a photo of your own {what}.', { what: word })}</b> {tr('Customers see each shop’s real photo when they compare prices, so a fresh, clear photo wins orders.')} {tr('Tap')} <b>{tr('Edit')}</b> → <b>{tr('Take / upload photo')}</b>.</div></div>}
            {tab === 'add' && <div className="alert small"><span>💡</span><div>{fruits ? tr('You are a fruit shop: here are all the fruits on LocalPhoolwala.') : pooja ? tr('You are a pooja store: here are all the pooja items on LocalPhoolwala.') : tr('You are a flower shop: here are all the flowers on LocalPhoolwala.')} {tr('Pick an item you sell, enter YOUR price and upload YOUR photo. The city team checks it and approves — then customers see it.')} {tr('Item not in the list?')} <button type="button" className="link-btn" onClick={() => setTab('ask')}>{tr('Send a new item request')}</button>.</div></div>}
            {rows.length === 0 ? (
              <div className="card"><Empty icon={fruits ? '🍎' : pooja ? '🪔' : '🌼'} title={tab === 'mine' ? tr('No items on your menu yet') : tr('No more items to add')} action={tab === 'mine' && <Button className="mt" onClick={() => setTab('add')}>{tr('Pick your {what} from the list', { what: word })}</Button>} /></div>
            ) : (
              <div className="card pad-0">
                {rows.map((p) => {
                  const off = p.listed && !p.is_available;
                  return (
                    <div key={p.id} className={`menu-row ${off ? 'off' : ''}`}>
                      <div className="thumb-wrap">
                        {p.photo_url || p.image_url ? <img className="thumb" src={p.photo_url || p.image_url} alt="" loading="lazy" /> : <div className="thumb" />}
                        {p.listed && (p.photo_warning ? <span className="thumb-tag warned">{tr('Replace photo')}</span> : p.photo_status === 'pending' ? <span className="thumb-tag">⏳ {tr('Photo in review')}</span> : p.photo_url ? <span className="thumb-tag mine">{tr('Your photo')}</span> : <span className="thumb-tag">{tr('No photo')}</span>)}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div className="strong ellipsis">{nm(p)}{getLang() === 'te' && p.name_te ? <span className="muted small" style={{ fontWeight: 400 }}> · {p.name}</span> : null}</div>
                        {p.listed ? (
                          <div className="small"><b>{money(p.price)}</b> <span className="muted">{perUnit(p.unit_label, p.unit_grams)}</span> · <span className="muted">{tr('stock')} {p.unit_grams ? qtyLabel(p.stock_qty, p.unit_label, p.unit_grams) : p.stock_qty}</span>{!p.is_available && <> · <span style={{ color: 'var(--red-700)' }}>{tr('hidden')}</span></>}</div>
                        ) : <div className="small muted">{p.unit_grams ? tr('sold per {g}', { g: gramsText(p.unit_grams) }) : p.unit_label}</div>}
                        {p.listed && p.review_status === 'pending' && <div className="mt-s"><Badge tone="gold">⏳ {tr('Waiting for city team approval')}</Badge></div>}
                        {p.listed && p.review_status === 'rejected' && <div className="small" style={{ color: 'var(--red-700)' }}>✕ {tr('Not approved')}{p.review_note ? `: ${p.review_note}` : ''} — {tr('edit and save to send again')}</div>}
                        {p.listed && p.review_status === 'approved' && p.review_note && <div className="small" style={{ color: 'var(--red-700)' }}>📷 {tr('City team:')} {p.review_note}</div>}
                      </div>
                      <div className="row" style={{ gap: '.4rem' }}>
                        {p.listed && p.review_status === 'approved' && <Switch checked={p.is_available} onChange={(v) => run(() => api.put(`/shop/catalog/${p.id}`, { price: p.price, stock_qty: p.stock_qty, is_available: v }), v ? tr('Now selling') : tr('Hidden from customers')).then(data.reload)} />}
                        <Button size="sm" variant={p.listed ? 'secondary' : 'soft'} onClick={() => setEdit(p)}>{p.listed ? tr('Edit') : tr('Add')}</Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            </>}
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
  const [file, setFile] = useState(null);
  if (p && (!f || f.id !== p.id)) { setF({ id: p.id, price: p.price ?? '', stock_qty: p.stock_qty ?? 20, is_available: p.listed ? p.is_available : true }); setFile(null); }
  if (!p || !f) return null;
  const isNew = !p.listed;
  async function save() {
    await run(async () => {
      await api.put(`/shop/catalog/${p.id}`, { price: Number(f.price), stock_qty: Number(f.stock_qty) || 0, is_available: f.is_available });
      if (file) await api.upload(`/shop/catalog/${p.id}/photo`, file);
    }, isNew || p.review_status === 'rejected' ? tr('Sent to the city team — customers see it after approval') : tr('Saved'));
    onSaved();
  }
  const stockText = p.unit_grams ? ` = ${qtyLabel(Number(f.stock_qty) || 0, p.unit_label, p.unit_grams)}` : '';
  return (
    <Modal open={!!p} title={p.listed ? tr('Edit {name}', { name: p.name }) : tr('Add {name}', { name: p.name })} onClose={onClose}
      footer={<>
        {p.listed && <Button variant="danger secondary" onClick={() => window.confirm(tr('Remove this item from your menu?')) && run(() => api.del(`/shop/catalog/${p.id}`), tr('Removed from menu')).then(onSaved)}>{tr('Remove')}</Button>}
        <div className="grow" />
        <Button loading={busy} disabled={!(Number(f.price) > 0)} onClick={() => save().catch(() => {})}>{isNew ? tr('Send for approval') : tr('Save')}</Button>
      </>}>
      <div className="stack">
        <div className="row">{p.image_url && <img className="thumb lg" src={p.image_url} alt="" />}<div><b>{p.name}</b>{p.name_te && <div className="te muted">{p.name_te}</div>}<div className="small muted">{p.unit_grams ? tr('Sold in steps of {g}', { g: gramsText(p.unit_grams) }) : tr('One unit = {u}', { u: p.unit_label })}</div></div></div>
        <div className="form-grid">
          <Input label={`${tr('Your price')} ${perUnit(p.unit_label, p.unit_grams)} (₹)`} type="number" step="any" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })}
            hint={isNew ? tr('Your own selling price — the city team checks it') : undefined} />
          <Input label={`${tr('Stock today')} (${p.unit_grams ? tr('{g} packs', { g: gramsText(p.unit_grams) }) : tr('units')})`} type="number" min="0" step="1" inputMode="numeric" value={f.stock_qty} onChange={(e) => setF({ ...f, stock_qty: e.target.value })} hint={stockText ? `${tr('In weight')}${stockText}` : tr('Goes down by itself with every order')} />
        </div>
        <Switch checked={f.is_available} onChange={(v) => setF({ ...f, is_available: v })} label={tr('Show to customers')} />
        {p.listed ? <ItemPhoto p={p} onChanged={onPhoto} /> : (
          <label className="btn secondary sm" style={{ alignSelf: 'flex-start' }}>
            <Icon name="camera" size={16} /> {file ? file.name : tr('Take / upload your photo')}
            <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={(e) => setFile(e.target.files?.[0] || null)} aria-label={tr('Take / upload your photo')} />
          </label>
        )}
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
    try { onChanged(await run(() => api.upload(`/shop/catalog/${p.id}/photo`, file), tr('Photo sent to the city team — customers see it after approval'))); } catch { /* shown */ }
  };
  return (
    <div className="item-photo">
      {p.photo_status === 'pending' && <div className="small" style={{ color: 'var(--gold-700)', fontWeight: 600 }}>⏳ {tr('This photo is waiting for city team approval.')}</div>}
      {p.photo_warning && <div className="item-photo-warn">⚠️ <b>{tr('City team:')}</b> {p.photo_warning}. {tr('This photo is hidden from customers — please upload a fresh, clear photo of today’s stock.')}</div>}
      <div className="item-photo-pic">
        {p.photo_url ? <img src={p.photo_url} alt={`${tr('Your photo')}: ${p.name}`} /> : <div className="none"><Icon name="camera" size={26} /><span>{tr('No photo yet')}</span></div>}
      </div>
      <div className="stack" style={{ gap: '.4rem' }}>
        <b>{tr('Your photo')}</b>
        <span className="small muted">{p.photo_url ? `${tr('Customers see this photo with your price')}${p.photo_at ? ` · ${tr('added {when}', { when: ago(p.photo_at) })}` : ''}. ${tr('Change it when your stock changes.')}` : tr('Customers see each shop’s own photo when they compare. Without one they see a sample photo.')}</span>
        <div className="row wrap" style={{ gap: '.4rem' }}>
          <label className={`btn sm ${busy ? 'disabled' : ''}`}>
            <Icon name="camera" size={16} /> {p.photo_url ? tr('Change photo') : tr('Take / upload photo')}
            <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={pickFile} disabled={busy} aria-label={tr('Upload your photo of this item')} />
          </label>
          {p.photo_url && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api.del(`/shop/catalog/${p.id}/photo`), tr('Photo removed')).then(onChanged).catch(() => {})}>{tr('Remove photo')}</Button>}
        </div>
        <span className="tiny muted">{tr('JPG, PNG or WebP, up to 5 MB.')}</span>
      </div>
    </div>
  );
}

const UNITS = ['piece', 'pack', 'box', 'set', 'bunch', 'dozen'];
const REQ_TONE = { requested: 'gold', approved: 'green', rejected: 'red' };
const REQ_TEXT = { requested: 'Waiting for the city team', approved: 'Approved — on your menu', rejected: 'Not added' };

/** Any shop: ask the city team to add an item that is not in the list (own price + photo).
 *  It goes live on this shop's menu only after the city team approves it. */
function ItemRequests({ categories, onApproved }) {
  const list = useData(() => api.get('/shop/item-requests'), []);
  const [open, setOpen] = useState(false);
  return (
    <div className="stack">
      <div className="alert small"><span>📝</span><div>{tr('Selling something that is not in the list? Send it to the city team with your price and photo. Once they approve it, it shows on your menu for customers.')}</div></div>
      <div><Button onClick={() => setOpen(true)}><Icon name="plus" size={16} /> {tr('Ask for a new item')}</Button></div>
      <Async state={list}>
        {(rows) => rows.length === 0 ? <div className="card"><Empty icon="📝" title={tr('No requests yet')} /></div> : (
          <div className="card pad-0">
            {rows.map((r) => (
              <div key={r.id} className="menu-row req-row">
                <div className="thumb-wrap">{r.photo_url ? <img className="thumb" src={r.photo_url} alt="" loading="lazy" /> : <div className="thumb" />}</div>
                <div style={{ minWidth: 0 }}>
                  <div className="strong ellipsis">{getLang() === 'te' && r.name_te ? r.name_te : r.name}</div>
                  <div className="small"><b>{money(r.price)}</b> <span className="muted">/ {r.unit_label}{r.mrp ? ` · MRP ${money(r.mrp)}` : ''}{r.category_name ? ` · ${r.category_name}` : ''} · {ago(r.created_at)}</span></div>
                  <div className="mt-s"><Badge tone={REQ_TONE[r.status]}>{tr(REQ_TEXT[r.status])}</Badge></div>
                  {r.status === 'rejected' && r.reason && <div className="small" style={{ color: 'var(--red-700)' }}>{tr('City team:')} {r.reason}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Async>
      <RequestItem open={open} categories={categories} onClose={() => setOpen(false)} onSent={() => { setOpen(false); list.reload(); onApproved?.(); }} />
    </div>
  );
}

const NEW_REQ = { name: '', name_te: '', category_id: '', sell_unit: 'piece', unit_label: '', mrp: '', price: '', stock_qty: 10, note: '' };
function RequestItem({ open, categories, onClose, onSent }) {
  const [f, setF] = useState(NEW_REQ);
  const [file, setFile] = useState(null);
  const [run, busy] = useAction();
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const send = async (e) => {
    e.preventDefault();
    const fd = new FormData();
    for (const [k, v] of Object.entries(f)) if (v !== '' && v != null) fd.append(k, v);
    if (file) fd.append('file', file);
    try { await run(() => api.post('/shop/item-requests', fd), tr('Sent to the city team')); setF(NEW_REQ); setFile(null); onSent(); } catch { /* shown */ }
  };
  return (
    <Modal open={open} title={tr('Ask for a new item')} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{tr('Cancel')}</Button><div className="grow" /><Button type="submit" form="req-item" loading={busy}>{tr('Send to city team')}</Button></>}>
      <form id="req-item" className="stack" onSubmit={send}>
        <div className="form-grid">
          <Input label={tr('Item name')} required minLength={2} maxLength={80} value={f.name} onChange={set('name')} placeholder="Kalasam Cloth (Red)" />
          <Input label={tr('Name in Telugu (optional)')} maxLength={80} value={f.name_te} onChange={set('name_te')} />
        </div>
        <div className="form-grid">
          <Select label={tr('Category')} value={f.category_id} onChange={set('category_id')} options={[{ value: '', label: tr('Not sure') }, ...categories.map((c) => ({ value: c.id, label: nm(c) }))]} />
          <Select label={tr('Sold as')} value={f.sell_unit} onChange={set('sell_unit')} options={UNITS.map((u) => ({ value: u, label: tr(u) }))} />
        </div>
        <Input label={tr('One unit is')} maxLength={40} value={f.unit_label} onChange={set('unit_label')} placeholder={tr('e.g. 100 g, 1 piece, pack of 12')} />
        <div className="form-grid">
          <Input label={tr('Your price (₹)')} required type="number" step="any" inputMode="decimal" value={f.price} onChange={set('price')} />
          <Input label={tr('MRP (₹, if printed)')} type="number" step="any" inputMode="decimal" value={f.mrp} onChange={set('mrp')} />
        </div>
        <Input label={tr('Stock today')} type="number" min="0" step="1" inputMode="numeric" value={f.stock_qty} onChange={set('stock_qty')} />
        <Textarea label={tr('Note for the city team (optional)')} maxLength={300} rows={2} value={f.note} onChange={set('note')} />
        <label className="btn secondary sm" style={{ alignSelf: 'flex-start' }}>
          <Icon name="camera" size={16} /> {file ? file.name : tr('Add your photo')}
          <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => setFile(e.target.files?.[0] || null)} aria-label={tr('Add a photo (optional)')} />
        </label>
      </form>
    </Modal>
  );
}
