import { useState } from 'react';
import { api } from '../api.js';
import { useLoad, Loading, ErrorMsg, useAction, Modal, DeptTabs } from '../core.jsx';
import { fmtDate } from '../format.js';

export function CategoriesPage() {
  const [department, setDepartment] = useState('flowers');
  const list = useLoad(`/categories?department=${department}`);
  const [edit, setEdit] = useState(null);
  const { busy, run } = useAction();

  const save = async (c) => {
    const body = { ...c, sort_order: Number(c.sort_order || 0) };
    if (await run(() => api(c.id ? `/categories/${c.id}` : '/categories', { method: c.id ? 'PUT' : 'POST', body }), 'Category saved')) {
      setEdit(null);
      list.reload();
    }
  };
  const remove = async (c) => {
    if (!window.confirm(`Delete category "${c.name}"? Its products stay, only the grouping is removed.`)) return;
    if (await run(() => api(`/categories/${c.id}`, { method: 'DELETE' }), 'Category deleted')) list.reload();
  };

  return (
    <div>
      <div className="page-head">
        <h1>Categories</h1>
        <button className="btn btn-primary" onClick={() => setEdit({ department, name: '', name_te: '', description: '', icon: '🌸', is_purpose: false, is_visible: true, show_on_home: true, sort_order: (list.data?.length || 0) + 1 })}>+ Add category</button>
      </div>
      <DeptTabs value={department} onChange={setDepartment} />
      {department === 'fruits' && <p className="small muted">The Fruits tab shows all fruits in one list — categories are optional here.</p>}
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorMsg error={list.error} /> : (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th>Order</th><th>Category</th><th>Products</th><th>Purpose tile</th><th>Visible</th><th /></tr></thead>
            <tbody>
              {list.data.map((c) => (
                <tr key={c.id} className={c.is_visible ? '' : 'row-muted'}>
                  <td>{c.sort_order}</td>
                  <td><strong>{c.image_url ? <img src={c.image_url} alt="" width={28} height={28} style={{ verticalAlign: 'middle', objectFit: 'contain' }} /> : c.icon} {c.name}</strong> {c.name_te && <span className="muted">· {c.name_te}</span>}<div className="small muted">/{c.slug}</div></td>
                  <td>{c.product_count}</td>
                  <td>{c.is_purpose ? '✓ Home page' : '—'}</td>
                  <td>{c.is_visible ? (c.show_on_home === false ? 'Yes · not on home grid' : 'Yes') : 'Hidden'}</td>
                  <td className="nowrap"><button className="btn btn-xs btn-ghost" onClick={() => setEdit(c)}>Edit</button> <button className="btn btn-xs btn-danger-ghost" onClick={() => remove(c)}>Delete</button></td>
                </tr>
              ))}
              {!list.data.length && <tr><td colSpan={6} className="center muted">No categories.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {edit && <CategoryModal value={edit} busy={busy} onClose={() => setEdit(null)} onSave={save} />}
    </div>
  );
}

function CategoryModal({ value, onClose, onSave, busy }) {
  const [c, setC] = useState(value);
  const set = (k) => (e) => setC((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  return (
    <Modal title={c.id ? 'Edit category' : 'New category'} onClose={onClose}>
      <div className="form-grid">
        <label className="field"><span>Name *</span><input value={c.name} onChange={set('name')} autoFocus /></label>
        <label className="field"><span>Telugu name</span><input value={c.name_te || ''} onChange={set('name_te')} lang="te" /></label>
        <label className="field"><span>Icon (emoji)</span><input value={c.icon || ''} onChange={set('icon')} maxLength={8} /></label>
        <label className="field"><span>Order</span><input type="number" value={c.sort_order} onChange={set('sort_order')} /></label>
        <label className="field span-2"><span>Description</span><textarea rows={2} value={c.description || ''} onChange={set('description')} /></label>
        <label className="check span-2"><input type="checkbox" checked={c.is_purpose} onChange={set('is_purpose')} /> Show as a “What do you need flowers for?” tile on the home page</label>
        <label className="check span-2"><input type="checkbox" checked={c.is_visible} onChange={set('is_visible')} /> Visible to customers</label>
        <label className="check span-2"><input type="checkbox" checked={c.show_on_home !== false} onChange={set('show_on_home')} /> Show as a tile in “All Flower Categories” on the home page (untick for a seasonal page opened from a banner)</label>
      </div>
      <div className="modal-actions"><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || c.name.trim().length < 2} onClick={() => onSave(c)}>Save</button></div>
    </Modal>
  );
}

export function CollectionsPage() {
  const list = useLoad('/collections');
  const flowers = useLoad('/products?department=flowers');
  const fruits = useLoad('/products?department=fruits');
  const [edit, setEdit] = useState(null);
  const { busy, run } = useAction();
  const products = [...(flowers.data || []), ...(fruits.data || [])];

  const save = async (c) => {
    if (await run(() => api(c.id ? `/collections/${c.id}` : '/collections', { method: c.id ? 'PUT' : 'POST', body: { ...c, sort_order: Number(c.sort_order || 0) } }), 'Collection saved')) {
      setEdit(null);
      list.reload();
    }
  };
  const remove = async (c) => {
    if (window.confirm(`Delete "${c.name}"?`) && (await run(() => api(`/collections/${c.id}`, { method: 'DELETE' }), 'Deleted'))) list.reload();
  };

  return (
    <div>
      <div className="page-head">
        <h1>Festival collections</h1>
        <button className="btn btn-primary" onClick={() => setEdit({ name: '', name_te: '', description: '', starts_on: '', ends_on: '', is_active: true, sort_order: 0, product_ids: [] })}>+ New collection</button>
      </div>
      <p className="muted small">Collections appear on the home page between their start and end dates — e.g. Bathukamma, Bonalu, Ugadi, Sankranti, Dasara, Diwali, Ganesh Chaturthi.</p>
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorMsg error={list.error} /> : (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th>Collection</th><th>Shows</th><th>Products</th><th>Active</th><th /></tr></thead>
            <tbody>
              {list.data.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong>{c.name_te && <span className="muted"> · {c.name_te}</span>}</td>
                  <td className="small">{c.starts_on ? fmtDate(c.starts_on) : 'Always'} → {c.ends_on ? fmtDate(c.ends_on) : 'no end'}</td>
                  <td>{c.product_ids.length}</td>
                  <td>{c.is_active ? 'Yes' : 'No'}</td>
                  <td className="nowrap"><button className="btn btn-xs btn-ghost" onClick={() => setEdit({ ...c, starts_on: c.starts_on || '', ends_on: c.ends_on || '' })}>Edit</button> <button className="btn btn-xs btn-danger-ghost" onClick={() => remove(c)}>Delete</button></td>
                </tr>
              ))}
              {!list.data.length && <tr><td colSpan={5} className="center muted">No collections yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {edit && (
        <Modal title={edit.id ? 'Edit collection' : 'New collection'} onClose={() => setEdit(null)} wide>
          <CollectionForm value={edit} products={products} busy={busy} onSave={save} onClose={() => setEdit(null)} />
        </Modal>
      )}
    </div>
  );
}

function CollectionForm({ value, products, onSave, onClose, busy }) {
  const [c, setC] = useState(value);
  const [filter, setFilter] = useState('');
  const set = (k) => (e) => setC((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const toggle = (id) => setC((s) => ({ ...s, product_ids: s.product_ids.includes(id) ? s.product_ids.filter((x) => x !== id) : [...s.product_ids, id] }));
  return (
    <>
      <div className="form-grid">
        <label className="field"><span>Name *</span><input value={c.name} onChange={set('name')} placeholder="Bathukamma Specials" /></label>
        <label className="field"><span>Telugu name</span><input value={c.name_te || ''} onChange={set('name_te')} /></label>
        <label className="field"><span>Show from</span><input type="date" value={c.starts_on} onChange={set('starts_on')} /></label>
        <label className="field"><span>Show until</span><input type="date" value={c.ends_on} onChange={set('ends_on')} /></label>
        <label className="field span-2"><span>Description</span><input value={c.description || ''} onChange={set('description')} /></label>
        <label className="check"><input type="checkbox" checked={c.is_active} onChange={set('is_active')} /> Active</label>
      </div>
      <h3 className="mt">Products ({c.product_ids.length})</h3>
      <input type="search" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="check-grid scroll">
        {products.filter((p) => p.name.toLowerCase().includes(filter.toLowerCase())).map((p) => (
          <label key={p.id} className="check"><input type="checkbox" checked={c.product_ids.includes(p.id)} onChange={() => toggle(p.id)} /> {p.department === 'fruits' ? '🍎' : '🌸'} {p.name}</label>
        ))}
      </div>
      <div className="modal-actions"><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || c.name.trim().length < 2} onClick={() => onSave(c)}>Save</button></div>
    </>
  );
}
