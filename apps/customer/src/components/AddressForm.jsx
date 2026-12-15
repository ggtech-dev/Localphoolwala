import { useState } from 'react';
import { Button, Input, ErrorBox } from '@phoolwala/shared/ui.jsx';
import { LocationPicker } from '@phoolwala/shared/map.jsx';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { api } from '../api.js';

/** Add / edit an address with an exact map pin */
export function AddressForm({ initial, start, onSaved, onCancel }) {
  const { user } = useSession();
  const [f, setF] = useState(() => initial || { label: 'Home', contact_name: user?.name || '', contact_phone: user?.phone || '', line1: '', landmark: '', city: '', pincode: '' });
  const [pt, setPt] = useState(initial ? { lat: Number(initial.lat), lng: Number(initial.lng) } : start || null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function save(e) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const body = { ...f, lat: pt.lat, lng: pt.lng };
      const saved = initial?.id ? await api.put(`/customer/addresses/${initial.id}`, body) : await api.post('/customer/addresses', body);
      onSaved(saved);
    } catch (x) { setErr(x); } finally { setBusy(false); }
  }

  return (
    <form className="stack" onSubmit={save}>
      <LocationPicker value={pt} onChange={setPt} className="short" autoLocate={!initial && !start} />
      <div className="chips">
        {['Home', 'Work', 'Parents', 'Temple', 'Other'].map((l) => <button type="button" key={l} className={`chip ${f.label === l ? 'active' : ''}`} onClick={() => setF((x) => ({ ...x, label: l }))}>{l}</button>)}
      </div>
      <Input label="House no., street, area" required value={f.line1} onChange={set('line1')} placeholder="e.g. 4-12, Mustabad Road, Prashanth Nagar" />
      <Input label="Landmark (helps the rider)" value={f.landmark || ''} onChange={set('landmark')} placeholder="Near Venkateswara temple" />
      <div className="form-grid">
        <Input label="Town / city" required value={f.city} onChange={set('city')} placeholder="Siddipet" />
        <Input label="Pincode" required inputMode="numeric" maxLength={6} value={f.pincode} onChange={set('pincode')} placeholder="502103" />
      </div>
      <div className="form-grid">
        <Input label="Receiver name" required value={f.contact_name} onChange={set('contact_name')} />
        <Input label="Receiver mobile" required inputMode="numeric" maxLength={10} value={f.contact_phone} onChange={set('contact_phone')} />
      </div>
      <ErrorBox error={err} />
      <div className="row">
        {onCancel && <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" className="grow" loading={busy} disabled={!pt}>Save address</Button>
      </div>
    </form>
  );
}
