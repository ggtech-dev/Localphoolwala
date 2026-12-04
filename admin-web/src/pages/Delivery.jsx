import { useState } from 'react';
import { api } from '../api.js';
import { useLoad, Loading, ErrorMsg, useAction, Modal } from '../core.jsx';
import { inr, fmtDate } from '../format.js';

export default function DeliveryPage() {
  const areas = useLoad('/delivery/areas');
  const slots = useLoad('/delivery/slots');
  const closed = useLoad('/delivery/closed-dates');
  const [editArea, setEditArea] = useState(null);
  const [editSlot, setEditSlot] = useState(null);
  const [cd, setCd] = useState({ closed_date: '', reason: '' });
  const { busy, run } = useAction();

  const saveArea = async (a) => {
    const body = {
      ...a,
      pincodes: String(a.pincodes_text).split(/[\s,]+/).filter(Boolean),
      delivery_fee: Number(a.delivery_fee), free_delivery_above: a.free_delivery_above === '' ? null : Number(a.free_delivery_above),
      min_order_amount: Number(a.min_order_amount || 0), asap_eta_minutes: Number(a.asap_eta_minutes), asap_fee: Number(a.asap_fee || 0),
    };
    delete body.pincodes_text;
    if (await run(() => api(a.id ? `/delivery/areas/${a.id}` : '/delivery/areas', { method: a.id ? 'PUT' : 'POST', body }), 'Area saved')) { setEditArea(null); areas.reload(); }
  };
  const saveSlot = async (s) => {
    const body = { ...s, capacity: Number(s.capacity), cutoff_minutes: Number(s.cutoff_minutes), sort_order: Number(s.sort_order || 0), area_ids: s.area_ids?.length ? s.area_ids : null };
    if (await run(() => api(s.id ? `/delivery/slots/${s.id}` : '/delivery/slots', { method: s.id ? 'PUT' : 'POST', body }), 'Slot saved')) { setEditSlot(null); slots.reload(); }
  };
  const del = async (path, label, reload) => {
    if (!window.confirm(`Delete ${label}? (If orders use it, it will be switched off instead.)`)) return;
    if (await run(() => api(path, { method: 'DELETE' }), 'Done')) reload();
  };
  const addClosed = async (e) => {
    e.preventDefault();
    if (await run(() => api('/delivery/closed-dates', { method: 'POST', body: cd }), 'Closed date added')) { setCd({ closed_date: '', reason: '' }); closed.reload(); }
  };

  return (
    <div className="stack">
      <div className="page-head"><h1>Delivery & slots</h1></div>

      <section className="card pad">
        <div className="row-between"><h2>Service areas (Telangana)</h2>
          <button className="btn btn-sm btn-primary" onClick={() => setEditArea({ name: '', city: 'Hyderabad', pincodes_text: '', delivery_fee: 40, free_delivery_above: 999, min_order_amount: 0, asap_enabled: true, asap_eta_minutes: 90, asap_fee: 0, is_active: true })}>+ Add area</button>
        </div>
        {areas.loading && !areas.data ? <Loading /> : <ErrorMsg error={areas.error} />}
        {areas.data && (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Area</th><th>Pincodes</th><th className="num">Fee</th><th className="num">Free above</th><th className="num">Min order</th><th>Express</th><th /></tr></thead>
            <tbody>
              {areas.data.map((a) => (
                <tr key={a.id} className={a.is_active ? '' : 'row-muted'}>
                  <td><strong>{a.name}</strong><div className="small muted">{a.city}{a.is_active ? '' : ' · off'}</div></td>
                  <td className="small">{a.pincodes.join(', ')}</td>
                  <td className="num">{inr(a.delivery_fee)}</td>
                  <td className="num">{a.free_delivery_above ? inr(a.free_delivery_above) : '—'}</td>
                  <td className="num">{inr(a.min_order_amount)}</td>
                  <td className="small">{a.asap_enabled ? `~${a.asap_eta_minutes} min${Number(a.asap_fee) ? ` · +${inr(a.asap_fee)}` : ''}` : 'Off'}</td>
                  <td className="nowrap"><button className="btn btn-xs btn-ghost" onClick={() => setEditArea({ ...a, pincodes_text: a.pincodes.join(', '), free_delivery_above: a.free_delivery_above ?? '' })}>Edit</button> <button className="btn btn-xs btn-danger-ghost" onClick={() => del(`/delivery/areas/${a.id}`, a.name, areas.reload)}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      <section className="card pad">
        <div className="row-between"><h2>Delivery time slots</h2>
          <button className="btn btn-sm btn-primary" onClick={() => setEditSlot({ label: '', start_time: '09:00', end_time: '12:00', capacity: 15, cutoff_minutes: 90, area_ids: [], is_active: true, sort_order: (slots.data?.slots.length || 0) + 1 })}>+ Add slot</button>
        </div>
        <p className="small muted">Capacity = maximum orders per slot per day. Cut-off = how many minutes before the slot starts that booking closes. Booked counts are for today.</p>
        {slots.data && (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Slot</th><th>Time</th><th>Capacity</th><th>Booked today</th><th>Cut-off</th><th>Areas</th><th /></tr></thead>
            <tbody>
              {slots.data.slots.map((s) => (
                <tr key={s.id} className={s.is_active ? '' : 'row-muted'}>
                  <td><strong>{s.label}</strong>{!s.is_active && <span className="small muted"> · off</span>}</td>
                  <td>{s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}</td>
                  <td>{s.capacity}</td>
                  <td>{s.booked}</td>
                  <td>{s.cutoff_minutes >= 60 ? `${Math.round((s.cutoff_minutes / 60) * 10) / 10} h` : `${s.cutoff_minutes} min`} before</td>
                  <td className="small">{s.area_ids?.length ? s.area_ids.map((id) => areas.data?.find((a) => a.id === id)?.name).join(', ') : 'All areas'}</td>
                  <td className="nowrap"><button className="btn btn-xs btn-ghost" onClick={() => setEditSlot({ ...s, start_time: s.start_time.slice(0, 5), end_time: s.end_time.slice(0, 5), area_ids: s.area_ids || [] })}>Edit</button> <button className="btn btn-xs btn-danger-ghost" onClick={() => del(`/delivery/slots/${s.id}`, s.label, slots.reload)}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      <section className="card pad">
        <h2>Closed dates (no deliveries)</h2>
        <form className="row-gap" onSubmit={addClosed}>
          <input type="date" value={cd.closed_date} onChange={(e) => setCd({ ...cd, closed_date: e.target.value })} required aria-label="Closed date" />
          <input value={cd.reason} onChange={(e) => setCd({ ...cd, reason: e.target.value })} placeholder="Reason (optional)" />
          <button className="btn btn-sm btn-primary" disabled={busy}>Add</button>
        </form>
        <ul className="plain">
          {(closed.data || []).map((c) => (
            <li key={c.closed_date}>{fmtDate(c.closed_date)} {c.reason && <span className="muted">· {c.reason}</span>} <button className="link danger small" onClick={() => del(`/delivery/closed-dates/${c.closed_date}`, 'this date', closed.reload)}>remove</button></li>
          ))}
          {closed.data?.length === 0 && <li className="muted small">No upcoming closed dates.</li>}
        </ul>
      </section>

      {editArea && (
        <Modal title={editArea.id ? 'Edit area' : 'New area'} onClose={() => setEditArea(null)}>
          <AreaForm value={editArea} busy={busy} onSave={saveArea} onClose={() => setEditArea(null)} />
        </Modal>
      )}
      {editSlot && (
        <Modal title={editSlot.id ? 'Edit slot' : 'New slot'} onClose={() => setEditSlot(null)}>
          <SlotForm value={editSlot} areas={areas.data || []} busy={busy} onSave={saveSlot} onClose={() => setEditSlot(null)} />
        </Modal>
      )}
    </div>
  );
}

function AreaForm({ value, onSave, onClose, busy }) {
  const [a, setA] = useState(value);
  const set = (k) => (e) => setA((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  return (
    <>
      <div className="form-grid">
        <label className="field"><span>Area name *</span><input value={a.name} onChange={set('name')} /></label>
        <label className="field"><span>City *</span><input value={a.city} onChange={set('city')} /></label>
        <label className="field span-2"><span>Pincodes (comma or space separated) *</span><textarea rows={2} value={a.pincodes_text} onChange={set('pincodes_text')} placeholder="500001, 500004" /></label>
        <label className="field"><span>Delivery fee (₹)</span><input type="number" min="0" value={a.delivery_fee} onChange={set('delivery_fee')} /></label>
        <label className="field"><span>Free delivery above (₹)</span><input type="number" min="0" value={a.free_delivery_above} onChange={set('free_delivery_above')} placeholder="blank = never" /></label>
        <label className="field"><span>Minimum order (₹)</span><input type="number" min="0" value={a.min_order_amount} onChange={set('min_order_amount')} /></label>
        <label className="check"><input type="checkbox" checked={a.asap_enabled} onChange={set('asap_enabled')} /> Express (as soon as possible)</label>
        {a.asap_enabled && <>
          <label className="field"><span>Express ETA (minutes)</span><input type="number" min="10" value={a.asap_eta_minutes} onChange={set('asap_eta_minutes')} /></label>
          <label className="field"><span>Express extra fee (₹)</span><input type="number" min="0" value={a.asap_fee} onChange={set('asap_fee')} /></label>
        </>}
        <label className="check span-2"><input type="checkbox" checked={a.is_active} onChange={set('is_active')} /> Active</label>
      </div>
      <div className="modal-actions"><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={() => onSave(a)}>Save</button></div>
    </>
  );
}

function SlotForm({ value, areas, onSave, onClose, busy }) {
  const [s, setS] = useState(value);
  const set = (k) => (e) => setS((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const toggleArea = (id) => setS((x) => ({ ...x, area_ids: x.area_ids.includes(id) ? x.area_ids.filter((a) => a !== id) : [...x.area_ids, id] }));
  return (
    <>
      <div className="form-grid">
        <label className="field span-2"><span>Label shown to customers *</span><input value={s.label} onChange={set('label')} placeholder="Morning 8–11 AM" /></label>
        <label className="field"><span>Start</span><input type="time" value={s.start_time} onChange={set('start_time')} /></label>
        <label className="field"><span>End</span><input type="time" value={s.end_time} onChange={set('end_time')} /></label>
        <label className="field"><span>Max orders per day</span><input type="number" min="0" value={s.capacity} onChange={set('capacity')} /></label>
        <label className="field"><span>Cut-off (minutes before start)</span><input type="number" min="0" value={s.cutoff_minutes} onChange={set('cutoff_minutes')} /></label>
        <label className="field"><span>Order</span><input type="number" value={s.sort_order} onChange={set('sort_order')} /></label>
        <label className="check"><input type="checkbox" checked={s.is_active} onChange={set('is_active')} /> Active</label>
      </div>
      <fieldset className="mt"><legend className="small">Only for these areas (none selected = all areas)</legend>
        <div className="check-grid">{areas.map((a) => <label key={a.id} className="check"><input type="checkbox" checked={s.area_ids.includes(a.id)} onChange={() => toggleArea(a.id)} /> {a.name}</label>)}</div>
      </fieldset>
      <div className="modal-actions"><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || s.label.trim().length < 2} onClick={() => onSave(s)}>Save</button></div>
    </>
  );
}
