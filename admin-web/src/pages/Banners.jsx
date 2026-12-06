import { useState } from 'react';
import { api } from '../api.js';
import { useLoad, Loading, ErrorMsg, useAction, Modal } from '../core.jsx';
import { fmtDate } from '../format.js';

// Admin → Home banners: the scrolling advertisement at the top of the shop's home page.
const THEMES = [
  ['night', 'Night & gold (Ayyappa, Shiva)'],
  ['saffron', 'Saffron'],
  ['maroon', 'Maroon'],
  ['green', 'Green (Bathukamma, Ugadi)'],
  ['pink', 'Pink (Valentine, weddings)'],
  ['gold', 'Light gold'],
];
const PAGES = [['/flowers', 'All flowers'], ['/fruits', 'Fruits'], ['/event-planner', 'Event & bulk orders']];
const EMPTY = { title: '', title_te: '', subtitle: '', subtitle_te: '', cta_label: 'Shop now', link_url: '/flowers', theme: 'saffron', starts_on: '', ends_on: '', sort_order: 0, is_active: true, images: [] };

function showing(b, today) {
  if (!b.is_active) return ['off', 'Hidden'];
  if (b.starts_on && b.starts_on > today) return ['soon', `Starts ${fmtDate(b.starts_on)}`];
  if (b.ends_on && b.ends_on < today) return ['off', 'Ended'];
  return ['on', 'Showing now'];
}

export function BannersPage() {
  const list = useLoad('/banners');
  const cats = useLoad('/categories');
  const { busy, run } = useAction();
  const [edit, setEdit] = useState(null);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  const toggle = async (b) => {
    if (await run(() => api(`/banners/${b.id}/active`, { method: 'PATCH', body: { is_active: !b.is_active } }), b.is_active ? 'Banner hidden' : 'Banner shown')) list.reload();
  };
  const remove = async (b) => {
    if (window.confirm(`Delete the banner "${b.title}"?`) && (await run(() => api(`/banners/${b.id}`, { method: 'DELETE' }), 'Banner deleted'))) list.reload();
  };

  return (
    <div>
      <div className="page-head">
        <h1>🎉 Home banners</h1>
        <button className="btn btn-primary" onClick={() => setEdit({ ...EMPTY })}>+ New banner</button>
      </div>
      <p className="muted small">
        Advertisements that scroll at the top of the shop's home page — for a season (Ayyappa, Bathukamma, Diwali …) or an offer.
        Each shows only between its dates. Customers tap it to open the page you choose.
      </p>

      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorMsg error={list.error} /> : (
        <div className="banner-list">
          {list.data.map((b) => {
            const [state, label] = showing(b, today);
            return (
              <div key={b.id} className="card pad banner-row">
                <BannerPreview b={b} />
                <div className="banner-info">
                  <span className={`banner-state ${state}`}>{label}</span>
                  <p className="small muted">
                    {b.starts_on ? fmtDate(b.starts_on) : 'Always'} → {b.ends_on ? fmtDate(b.ends_on) : 'no end'} · opens <code>{b.link_url}</code>
                  </p>
                  <div className="row-gap">
                    <button className="btn btn-sm btn-primary" onClick={() => setEdit({ ...b, starts_on: b.starts_on || '', ends_on: b.ends_on || '', title_te: b.title_te || '', subtitle: b.subtitle || '', subtitle_te: b.subtitle_te || '' })}>Edit</button>
                    <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => toggle(b)}>{b.is_active ? 'Hide' : 'Show'}</button>
                    <button className="btn btn-sm btn-danger-ghost" disabled={busy} onClick={() => remove(b)}>Delete</button>
                  </div>
                </div>
              </div>
            );
          })}
          {!list.data.length && <div className="card pad center muted">No banners yet — add one with “+ New banner”.</div>}
        </div>
      )}

      {edit && (
        <Modal title={edit.id ? 'Edit banner' : 'New banner'} onClose={() => { setEdit(null); list.reload(); }} wide>
          <BannerForm
            value={edit}
            categories={(cats.data || []).filter((c) => c.department === 'flowers')}
            onSaved={(b, close) => { list.reload(); if (close) setEdit(null); else setEdit({ ...b, starts_on: b.starts_on || '', ends_on: b.ends_on || '' }); }}
            onClose={() => setEdit(null)}
          />
        </Modal>
      )}
    </div>
  );
}

function BannerForm({ value, categories, onSaved, onClose }) {
  const [b, setB] = useState(value);
  const { busy, run } = useAction();
  const set = (k) => (e) => setB((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const pages = [...PAGES, ...categories.map((c) => [`/flowers/${c.slug}`, `Category: ${c.name}`])];
  const custom = !pages.some(([url]) => url === b.link_url);

  const save = async (close) => {
    const body = { ...b, sort_order: Number(b.sort_order || 0), starts_on: b.starts_on || null, ends_on: b.ends_on || null };
    delete body.images;
    const saved = await run(() => api(b.id ? `/banners/${b.id}` : '/banners', { method: b.id ? 'PUT' : 'POST', body }), 'Banner saved');
    if (saved) { setB((s) => ({ ...s, ...saved })); onSaved(saved, close); }
  };
  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const form = new FormData();
    form.append('image', file);
    const r = await run(() => api(`/banners/${b.id}/images`, { method: 'POST', form }), 'Photo added');
    if (r) setB((s) => ({ ...s, images: r.images }));
  };
  const deity = async (e) => {
    const file = e?.target.files?.[0];
    if (e) e.target.value = '';
    if (e && !file) return;
    let r;
    if (file) {
      const form = new FormData();
      form.append('image', file);
      r = await run(() => api(`/banners/${b.id}/deity`, { method: 'POST', form }), 'God picture added');
    } else {
      if (!window.confirm('Remove the god picture from this banner?')) return;
      r = await run(() => api(`/banners/${b.id}/deity`, { method: 'DELETE' }), 'God picture removed');
    }
    if (r) setB((s) => ({ ...s, deity_image: r.deity_image }));
  };
  const photo = async (url, action) => {
    const r = await run(() => api(`/banners/${b.id}/images/${action}`, { method: 'POST', body: { url } }), action === 'remove' ? 'Photo removed' : 'Main photo changed');
    if (r) setB((s) => ({ ...s, images: r.images }));
  };

  return (
    <>
      <BannerPreview b={b} large />
      <div className="form-grid" style={{ marginTop: 14 }}>
        <label className="field"><span>Title (English) *</span><input value={b.title} onChange={set('title')} maxLength={80} placeholder="Lord Ayyappa Season Flowers" /></label>
        <label className="field"><span>Title (Telugu)</span><input value={b.title_te} onChange={set('title_te')} maxLength={80} lang="te" placeholder="అయ్యప్ప స్వామి సీజన్ పూలు" /></label>
        <label className="field"><span>Line under the title (English)</span><input value={b.subtitle} onChange={set('subtitle')} maxLength={160} /></label>
        <label className="field"><span>Line under the title (Telugu)</span><input value={b.subtitle_te} onChange={set('subtitle_te')} maxLength={160} lang="te" /></label>
        <label className="field"><span>Button text *</span><input value={b.cta_label} onChange={set('cta_label')} maxLength={30} /></label>
        <label className="field"><span>Button opens *</span>
          <select value={custom ? '__custom' : b.link_url} onChange={(e) => setB((s) => ({ ...s, link_url: e.target.value === '__custom' ? '/' : e.target.value }))}>
            {pages.map(([url, label]) => <option key={url} value={url}>{label}</option>)}
            <option value="__custom">Other shop page…</option>
          </select>
        </label>
        {custom && <label className="field"><span>Shop page address (starts with /)</span><input value={b.link_url} onChange={set('link_url')} placeholder="/p/lotus-garland" /></label>}
        <label className="field"><span>Colour</span>
          <select value={b.theme} onChange={set('theme')}>{THEMES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
        </label>
        <label className="field"><span>Show from</span><input type="date" value={b.starts_on} onChange={set('starts_on')} /></label>
        <label className="field"><span>Show until</span><input type="date" value={b.ends_on} onChange={set('ends_on')} /></label>
        <label className="field"><span>Order (smaller shows first)</span><input type="number" value={b.sort_order} onChange={set('sort_order')} /></label>
        <label className="check"><input type="checkbox" checked={b.is_active} onChange={set('is_active')} /> Show on the home page</label>
      </div>

      <h3 style={{ marginTop: 18 }}>Photos <span className="muted small">(up to 4 — the first is the big round one)</span></h3>
      {!b.id ? <p className="muted small">Save the banner first, then add photos.</p> : (
        <>
          <div className="img-grid">
            {b.images.map((url, i) => (
              <div key={url} className="banner-thumb">
                <img src={url} alt="" />
                {i === 0 ? <span className="badge">Main</span> : <button type="button" className="btn btn-xs btn-ghost" disabled={busy} onClick={() => photo(url, 'first')}>Make main</button>}
                <button type="button" className="btn btn-xs btn-danger-ghost" disabled={busy} onClick={() => photo(url, 'remove')}>Remove</button>
              </div>
            ))}
          </div>
          {b.images.length < 4 && (
            <label className="btn btn-ghost">
              📷 Add photo
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={upload} disabled={busy} />
            </label>
          )}
        </>
      )}

      <h3 style={{ marginTop: 18 }}>God picture <span className="muted small">(optional — shown in a tall gold frame; the flower photos become small circles beside it)</span></h3>
      {!b.id ? <p className="muted small">Save the banner first, then add the picture.</p> : (
        <div className="deity-edit">
          {b.deity_image ? <img src={b.deity_image} alt="God picture" /> : <span className="muted small">No god picture — the banner shows the flower photos only.</span>}
          <div className="row-gap">
            <label className="btn btn-ghost">
              🛕 {b.deity_image ? 'Change picture' : 'Add god picture'}
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={deity} disabled={busy} />
            </label>
            {b.deity_image && <button type="button" className="btn btn-danger-ghost" disabled={busy} onClick={() => deity(null)}>Remove</button>}
          </div>
          <p className="muted small">Tip: a picture with a plain or see-through background looks best. Use your own photo or one you have the right to use.</p>
        </div>
      )}

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
        {!b.id && <button className="btn btn-ghost" disabled={busy || b.title.trim().length < 2} onClick={() => save(false)}>Save &amp; add photos</button>}
        <button className="btn btn-primary" disabled={busy || b.title.trim().length < 2} onClick={() => save(true)}>Save</button>
      </div>
    </>
  );
}

/** Small copy of how the banner looks in the shop */
function BannerPreview({ b, large }) {
  return (
    <div className={`bp bp-${b.theme} ${large ? 'bp-large' : ''}`}>
      <div className="bp-text">
        <strong className="bp-title">{b.title || 'Banner title'}</strong>
        {b.title_te && <span className="bp-te" lang="te">{b.title_te}</span>}
        {b.subtitle && <span className="bp-sub">{b.subtitle}</span>}
        <span className="bp-cta">{b.cta_label || 'Shop now'} →</span>
      </div>
      {b.deity_image
        ? <div className="bp-photos bp-has-deity"><img className="bp-deity" src={b.deity_image} alt="" />{(b.images || []).slice(0, 2).map((u) => <img key={u} src={u} alt="" />)}</div>
        : <div className="bp-photos">{(b.images || []).slice(0, 4).map((u) => <img key={u} src={u} alt="" />)}</div>}
    </div>
  );
}
