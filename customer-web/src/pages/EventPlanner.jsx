import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../store.jsx';
import { ErrorBox } from '../components.jsx';

const OCCASIONS = ['Wedding', 'Engagement', 'Housewarming (Gruhapravesam)', 'Naming ceremony (Barasala)', 'Birthday party', 'Temple / pooja', 'Festival (Bathukamma, Bonalu…)', 'Corporate event', 'Other'];
const ITEMS = ['Varmala / garlands', 'Mandap decoration', 'Stage backdrop', 'Entrance toran', 'Car decoration', 'Bridal hair flowers', 'Welcome garlands', 'Loose flowers & petals', 'Bouquets', 'Fruit trays'];

export default function EventPlanner() {
  const { customer, config } = useApp();
  const [f, setF] = useState({
    name: customer?.name || '', phone: customer?.phone || '', occasion: OCCASIONS[0], event_date: '', guest_count: '', budget: '', location: '', notes: '',
  });
  const [picked, setPicked] = useState([]);
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);

  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const toggle = (item) => setPicked((p) => (p.includes(item) ? p.filter((x) => x !== item) : [...p, item]));

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    const requested = [picked.length ? `Items: ${picked.join(', ')}` : '', f.notes].filter(Boolean).join('\n');
    if (requested.length < 5) return setError('Choose the items you need or describe them');
    if (photo && photo.size > 5 * 1024 * 1024) return setError('Photo must be 5 MB or smaller');
    const form = new FormData();
    Object.entries({ name: f.name, phone: f.phone, occasion: f.occasion, event_date: f.event_date, guest_count: f.guest_count, budget: f.budget, location: f.location })
      .forEach(([k, v]) => form.append(k, v));
    form.append('requested_items', requested);
    if (photo) form.append('reference_image', photo);
    setBusy(true);
    try {
      setDone(await api('/enquiries', { method: 'POST', form }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="container page narrow">
        <div className="alert alert-success big-success">
          <span className="big-emoji" aria-hidden="true">💐</span>
          <div><strong>Request received (#{done.id})</strong><br />Our event team will call you with a quotation. Nothing is booked until you accept the quotation and we confirm it.</div>
        </div>
        {customer ? <Link to="/account" className="btn btn-primary">See my requests</Link> : <Link to="/login?next=/account" className="btn btn-primary">Sign in to see the quotation</Link>}
      </div>
    );
  }

  return (
    <div className="container page narrow">
      <h1>📋 Event Flower Planner</h1>
      <p className="muted">For weddings, temples and large functions. Tell us what you need — we reply with a quotation, usually within a few hours.</p>
      <form className="card pad stack" onSubmit={submit}>
        <div className="form-grid">
          <label className="field"><span>Your name *</span><input value={f.name} onChange={set('name')} required maxLength={80} /></label>
          <label className="field"><span>Mobile *</span><input inputMode="numeric" maxLength={10} value={f.phone} onChange={(e) => setF((s) => ({ ...s, phone: e.target.value.replace(/\D/g, '') }))} required /></label>
          <label className="field"><span>Occasion *</span><select value={f.occasion} onChange={set('occasion')}>{OCCASIONS.map((o) => <option key={o}>{o}</option>)}</select></label>
          <label className="field"><span>Event date</span><input type="date" min={config?.today} value={f.event_date} onChange={set('event_date')} /></label>
          <label className="field"><span>Approx. guests</span><input type="number" min="0" value={f.guest_count} onChange={set('guest_count')} /></label>
          <label className="field"><span>Budget (₹)</span><input type="number" min="0" step="500" value={f.budget} onChange={set('budget')} /></label>
          <label className="field span-2"><span>Venue / area</span><input value={f.location} onChange={set('location')} maxLength={200} placeholder="e.g. Function hall, Kukatpally" /></label>
        </div>
        <fieldset className="option-group">
          <legend>What do you need?</legend>
          <div className="option-chips">
            {ITEMS.map((it) => (
              <label key={it} className={`option-chip ${picked.includes(it) ? 'on' : ''}`}>
                <input type="checkbox" checked={picked.includes(it)} onChange={() => toggle(it)} /><span>{it}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="field"><span>Details, colours, quantities</span><textarea rows={4} maxLength={1500} value={f.notes} onChange={set('notes')} placeholder="e.g. Red & white theme, 2 varmalas, 30 welcome garlands" /></label>
        <label className="field"><span>Reference photo (optional, JPG/PNG/WEBP up to 5 MB)</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] || null)} /></label>
        {error && <ErrorBox message={error} />}
        <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Sending…' : 'Request a quotation'}</button>
      </form>
    </div>
  );
}
