import { useState } from 'react';
import { Async, Badge, Button, DataTable, Input, Modal, Select, Switch, Textarea, Segmented, UploadButton, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { money } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

const UNITS = ['piece', 'bunch', 'garland', 'string', 'set', 'pack', 'basket', 'box', 'dozen', 'tray', 'weight'];
const DEPT = { flowers: { one: 'flower', many: 'Flowers', icon: '🌸' }, fruits: { one: 'fruit', many: 'Fruits', icon: '🍎' }, pooja: { one: 'pooja item', many: 'Pooja items', icon: '🪔' } };
const slugify = (s) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

export default function Catalog() {
  useTitle('Catalogue');
  const st = useData(() => api.get('/super/catalog'), []);
  const [dept, setDept] = useState('flowers');
  const [tab, setTab] = useState('products');
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  return (
    <Async state={st}>
      {({ categories: allCats, products: allProducts }) => {
        const d = DEPT[dept];
        const categories = allCats.filter((c) => (c.department || 'flowers') === dept);
        const products = allProducts.filter((p) => (p.department || 'flowers') === dept);
        const list = products.filter((p) => (!cat || (p.category_ids || []).includes(Number(cat))) && (!q || `${p.name} ${p.name_te || ''}`.toLowerCase().includes(q.toLowerCase())));
        return (
          <div className="stack">
            <p className="muted" style={{ margin: 0 }}>The master list of flowers, fruits and pooja items. Each shop type picks only from its own list and sets its own prices; pooja items carry an MRP that no store may go above.</p>
            <Segmented value={dept} onChange={(v) => { setDept(v); setCat(''); }} options={[
              { value: 'flowers', label: `🌸 Flowers (${allProducts.filter((p) => (p.department || 'flowers') === 'flowers').length})` },
              { value: 'fruits', label: `🍎 Fruits (${allProducts.filter((p) => p.department === 'fruits').length})` },
              { value: 'pooja', label: `🪔 Pooja (${allProducts.filter((p) => p.department === 'pooja').length})` }]} />
            <div className="row wrap between">
              <Segmented value={tab} onChange={setTab} options={[{ value: 'products', label: `${d.many} (${products.length})` }, { value: 'categories', label: `Categories (${categories.length})` }]} />
              <Button onClick={() => setEdit({ type: tab === 'products' ? 'product' : 'category', row: null })}>+ New {tab === 'products' ? d.one : `${d.one} category`}</Button>
            </div>
            {tab === 'products' ? (
              <>
                <div className="row wrap">
                  <input className="input" style={{ maxWidth: 260 }} placeholder={`Search ${d.many.toLowerCase()}`} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${d.many.toLowerCase()}`} />
                  <Select value={cat} onChange={(e) => setCat(e.target.value)} options={[{ value: '', label: 'All categories' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} />
                </div>
                <DataTable rows={list} onRowClick={(p) => setEdit({ type: 'product', row: p })} columns={[
                  { key: 'name', label: dept === 'pooja' ? 'Item' : d.many.slice(0, -1), render: (p) => <div className="row"><img className="prod-thumb" src={p.image_url || '/logo.svg'} alt="" loading="lazy" /><div><b>{p.name}</b><div className="tiny muted te">{p.name_te}</div></div></div> },
                  { key: 'unit_label', label: 'Unit', render: (p) => `${p.unit_label}${p.sell_unit === 'weight' ? ' (by weight)' : ''}` },
                  { key: 'suggested_price', label: 'Suggested', num: true, render: (p) => (p.suggested_price ? money(p.suggested_price) : '–') },
                  ...(dept === 'pooja' ? [{ key: 'mrp', label: 'MRP', num: true, render: (p) => (p.mrp ? money(p.mrp) : '–') }] : []),
                  { key: 'shops_listing', label: 'Shops selling', num: true },
                  { key: 'avg_shop_price', label: 'Avg. shop price', num: true, render: (p) => (p.avg_shop_price ? money(p.avg_shop_price, { exact: true }) : '–') },
                  { key: 'is_active', label: 'Status', render: (p) => <Badge tone={p.is_active ? 'green' : ''}>{p.is_active ? 'Live' : 'Hidden'}</Badge> },
                ]} />
              </>
            ) : (
              <DataTable rows={categories} onRowClick={(c) => setEdit({ type: 'category', row: c })} columns={[
                { key: 'name', label: 'Category', render: (c) => <div className="row"><img className="prod-thumb" src={c.image_url || '/logo.svg'} alt="" /><div><b>{c.icon} {c.name}</b><div className="tiny muted te">{c.name_te}</div></div></div> },
                { key: 'slug', label: 'Slug' },
                { key: 'product_count', label: d.many, num: true },
                { key: 'sort_order', label: 'Order', num: true },
                { key: 'is_visible', label: 'Status', render: (c) => <Badge tone={c.is_visible ? 'green' : ''}>{c.is_visible ? 'Visible' : 'Hidden'}</Badge> },
              ]} />
            )}
            {edit?.type === 'product' && <ProductForm row={edit.row} dept={dept} categories={categories} onClose={() => setEdit(null)} onSaved={st.reload} />}
            {edit?.type === 'category' && <CategoryForm row={edit.row} dept={dept} onClose={() => setEdit(null)} onSaved={st.reload} />}
          </div>
        );
      }}
    </Async>
  );
}

function ProductForm({ row, dept, categories, onClose, onSaved }) {
  const d = DEPT[dept];
  const [f, setF] = useState(row ? {
    slug: row.slug, name: row.name, name_te: row.name_te || '', description: row.description || '', sell_unit: row.sell_unit, unit_label: row.unit_label,
    unit_grams: row.unit_grams || '', suggested_price: row.suggested_price || '', mrp: row.mrp || '', max_qty: row.max_qty, sort_order: row.sort_order, is_active: row.is_active,
    category_ids: row.category_ids || [],
  } : { slug: '', name: '', name_te: '', description: '', sell_unit: 'bunch', unit_label: '', unit_grams: '', suggested_price: '', mrp: '', max_qty: 50, sort_order: 100, is_active: true, category_ids: [] });
  const [img, setImg] = useState(row?.image_url);
  const [run, busy] = useAction();
  const [upBusy, setUpBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const weight = f.sell_unit === 'weight';
  const save = () => run(async () => {
    const body = { ...f, department: dept, unit_grams: weight ? Number(f.unit_grams) : null, suggested_price: f.suggested_price === '' ? null : Number(f.suggested_price), mrp: f.mrp === '' || f.mrp == null ? null : Number(f.mrp) };
    if (row) await api.put(`/super/products/${row.id}`, body); else await api.post('/super/products', body);
    onSaved(); onClose();
  }, row ? `${d.many.slice(0, -1)} saved` : `${d.many.slice(0, -1)} added`);
  return (
    <Modal open wide title={row ? row.name : `New ${d.one}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Back</Button><Button loading={busy} onClick={save}>Save</Button></>}>
      <div className="stack">
        {row && (
          <div className="row">
            <img className="prod-thumb" style={{ width: 72, height: 72 }} src={img || '/logo.svg'} alt="" />
            <UploadButton label="Change photo" accept="image/*" busy={upBusy} onFile={async (file) => { setUpBusy(true); try { const r = await run(() => api.upload(`/super/products/${row.id}/image`, file), 'Photo updated'); setImg(r.image_url); onSaved(); } catch { /* toast shown */ } finally { setUpBusy(false); } }} />
          </div>
        )}
        <div className="form-grid">
          <Input label="Name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, slug: row ? f.slug : slugify(e.target.value) })} />
          <Input label="Telugu name" className="te" value={f.name_te} onChange={set('name_te')} />
          <Input label="Slug (web address)" value={f.slug} onChange={set('slug')} />
          <Select label="Sold as" value={f.sell_unit} onChange={set('sell_unit')} options={UNITS.map((u) => ({ value: u, label: u === 'weight' ? 'by weight (grams)' : u }))} />
          <Input label="One unit is" hint={weight ? (dept === 'fruits' ? 'e.g. ½ kg' : 'e.g. 50 g') : dept === 'fruits' ? 'e.g. 12 pieces, 250 g box' : dept === 'pooja' ? 'e.g. 100 g, 1 piece, pack of 12' : 'e.g. 12 stems, 1 mura'} value={f.unit_label} onChange={set('unit_label')} />
          {weight && <Input label="Grams per unit" type="number" min="1" value={f.unit_grams} onChange={set('unit_grams')} />}
          <Input label="Suggested price (₹ per unit)" type="number" min="0" step="0.01" value={f.suggested_price} onChange={set('suggested_price')} />
          {(dept === 'pooja' || f.mrp) && <Input label="MRP (₹ per unit)" type="number" min="0" step="0.01" value={f.mrp} onChange={set('mrp')} hint="Shops cannot sell above this" error={f.mrp && f.suggested_price && Number(f.suggested_price) > Number(f.mrp) ? 'Suggested price is above the MRP' : undefined} />}
          <Input label="Max quantity per order" type="number" min="1" value={f.max_qty} onChange={set('max_qty')} />
          <Input label="Sort order" type="number" min="0" value={f.sort_order} onChange={set('sort_order')} />
        </div>
        <Textarea label="Description" value={f.description} onChange={set('description')} />
        <div>
          <div className="strong small">Categories</div>
          <div className="chips" style={{ flexWrap: 'wrap', marginTop: '.4rem' }}>
            {categories.map((c) => {
              const on = f.category_ids.includes(c.id);
              return <button key={c.id} type="button" className={`chip ${on ? 'active' : ''}`} onClick={() => setF({ ...f, category_ids: on ? f.category_ids.filter((x) => x !== c.id) : [...f.category_ids, c.id] })}>{c.icon} {c.name}</button>;
            })}
          </div>
        </div>
        <Switch checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} label={f.is_active ? 'Live — shops can sell it' : 'Hidden from customers'} />
      </div>
    </Modal>
  );
}

function CategoryForm({ row, dept, onClose, onSaved }) {
  const [f, setF] = useState(row ? { slug: row.slug, name: row.name, name_te: row.name_te || '', description: row.description || '', icon: row.icon || '', sort_order: row.sort_order, is_visible: row.is_visible }
    : { slug: '', name: '', name_te: '', description: '', icon: DEPT[dept].icon, sort_order: 100, is_visible: true });
  const [run, busy] = useAction();
  const [upBusy, setUpBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open title={row ? row.name : 'New category'} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Back</Button><Button loading={busy} onClick={() => run(async () => { const body = { ...f, department: row?.department || dept }; if (row) await api.put(`/super/categories/${row.id}`, body); else await api.post('/super/categories', body); onSaved(); onClose(); }, 'Category saved')}>Save</Button></>}>
      <div className="stack">
        <Input label="Name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, slug: row ? f.slug : slugify(e.target.value) })} />
        <Input label="Telugu name" value={f.name_te} onChange={set('name_te')} />
        <div className="form-grid">
          <Input label="Slug" value={f.slug} onChange={set('slug')} />
          <Input label="Emoji" maxLength={4} value={f.icon} onChange={set('icon')} />
          <Input label="Sort order" type="number" value={f.sort_order} onChange={set('sort_order')} />
        </div>
        <Textarea label="Description" value={f.description} onChange={set('description')} />
        <Switch checked={f.is_visible} onChange={(v) => setF({ ...f, is_visible: v })} label={f.is_visible ? ((row?.department || dept) === 'fruits' ? 'Visible on the Fruits page' : (row?.department || dept) === 'pooja' ? 'Visible on the Pooja page' : 'Visible on the home page') : 'Hidden'} />
        {row && <UploadButton label="Change picture" accept="image/*" busy={upBusy} onFile={async (file) => { setUpBusy(true); try { await run(() => api.upload(`/super/categories/${row.id}/image`, file), 'Picture updated'); onSaved(); } catch { /* toast shown */ } finally { setUpBusy(false); } }} />}
      </div>
    </Modal>
  );
}
