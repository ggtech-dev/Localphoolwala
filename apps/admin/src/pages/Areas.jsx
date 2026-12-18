import { useState } from 'react';
import { Async, DataTable, Button, Input, Modal, Switch, Badge, useAction, ErrorBox } from '@phoolwala/shared/ui.jsx';
import { LocationPicker } from '@phoolwala/shared/map.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { api } from '../api.js';

// Areas of the city: shops pick their area from this list when they sign up (no map for shops).
// The area's position is where customers' distance to the shop is measured from.
export default function Areas() {
  useTitle('Areas');
  const st = useData(() => api.get('/admin/areas'), []);
  const [edit, setEdit] = useState(null);   // null | {} (new) | area
  const [run] = useAction();
  return (
    <div className="stack">
      <div className="row wrap between">
        <p className="small muted" style={{ margin: 0, maxWidth: 640 }}>
          Shops choose their area from this list when they register, so their location is always inside the city.
          Add an area when a shop calls and its area is missing. Turn an area off to hide it from the list (shops already in it stay).
        </p>
        <Button onClick={() => setEdit({})}>+ Add area</Button>
      </div>
      <Async state={st}>
        {({ city, areas }) => (
          <>
            <DataTable rows={areas} onRowClick={(a) => setEdit(a)} empty="No areas yet — add the first one" columns={[
              { key: 'name', label: 'Area', render: (a) => <div><b>{a.name}</b>{a.name_te && <div className="tiny muted" lang="te">{a.name_te}</div>}</div> },
              { key: 'pincode', label: 'Pincode', render: (a) => a.pincode || '–' },
              { key: 'shops', label: 'Shops', num: true },
              { key: 'is_active', label: 'In the list', render: (a) => (
                <span onClick={(e) => e.stopPropagation()} role="presentation">
                  <Switch checked={a.is_active} label={a.is_active ? 'Shown' : 'Hidden'}
                    onChange={(v) => run(() => api.put(`/admin/areas/${a.id}`, { name: a.name, name_te: a.name_te || '', pincode: a.pincode || '', lat: a.lat, lng: a.lng, is_active: v }), v ? 'Area shown to shops' : 'Area hidden from the list').then(st.reload)} />
                </span>
              ) },
            ]} />
            <AreaForm area={edit} city={city} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); st.reload(); }} />
          </>
        )}
      </Async>
    </div>
  );
}

function AreaForm({ area, city, onClose, onSaved }) {
  const isNew = area && !area.id;
  const [f, setF] = useState(null);
  const [pt, setPt] = useState(null);
  const [err, setErr] = useState(null);
  const [run, busy] = useAction();
  // reset the form each time a different area opens
  const key = area ? area.id || 'new' : null;
  const [openKey, setOpenKey] = useState(null);
  if (key !== openKey) {
    setOpenKey(key);
    setErr(null);
    if (area) {
      setF({ name: area.name || '', name_te: area.name_te || '', pincode: area.pincode || '', is_active: area.is_active ?? true });
      setPt(area.lat ? { lat: Number(area.lat), lng: Number(area.lng) } : { lat: Number(city.center_lat), lng: Number(city.center_lng) });
    }
  }
  if (!area || !f) return null;
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save(e) {
    e.preventDefault(); setErr(null);
    const body = { ...f, lat: pt.lat, lng: pt.lng };
    try {
      await run(() => (isNew ? api.post('/admin/areas', body) : api.put(`/admin/areas/${area.id}`, body)), isNew ? 'Area added' : 'Area saved');
      onSaved();
    } catch (x) { setErr(x); }
  }
  return (
    <Modal open title={isNew ? 'Add area' : `Edit ${area.name}`} onClose={onClose} wide>
      <form className="stack" onSubmit={save}>
        <div className="form-grid">
          <Input label="Area name (English)" required minLength={2} maxLength={80} value={f.name} onChange={set('name')} placeholder="Prashanth Nagar" />
          <Input label="Area name (Telugu)" maxLength={80} value={f.name_te} onChange={set('name_te')} placeholder="ప్రశాంత్ నగర్" lang="te" />
          <Input label="Pincode" inputMode="numeric" maxLength={6} value={f.pincode} onChange={set('pincode')} placeholder="502103" />
        </div>
        <div className="label">Where is the area? Move the map so the pin in the centre is on the area (zoom in with + ).</div>
        <LocationPicker key={key} value={pt} onChange={setPt} className="tall" zoom={isNew ? 14 : 16} />
        {!isNew && Number(area.shops) > 0 && <div className="alert small"><span>ℹ️</span><div>{area.shops} shop(s) in this area move with it if you change the position.</div></div>}
        <ErrorBox error={err} />
        <div className="row"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button className="grow" loading={busy}>{isNew ? 'Add area' : 'Save'}</Button></div>
      </form>
    </Modal>
  );
}
