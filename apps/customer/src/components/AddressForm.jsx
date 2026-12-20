import { useEffect, useState } from 'react';
import { Button, Input, ErrorBox } from '@phoolwala/shared/ui.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { getPosition } from '@phoolwala/shared/hooks.js';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { api } from '../api.js';
import { useCities, CityAreaSelect, cityAt, kmBetween } from './CityArea.jsx';

const EXACT_M = 300;       // a phone outdoors / near a window: tens of metres; computers: kilometres
const NEAR_AREA_KM = 5;    // the phone's location must be near the chosen area

/**
 * Add / edit a delivery address without a map: city → area from a list, the house address in words,
 * and the phone's location taken in the background for the rider's navigation.
 * No usable phone location → the area's point is saved (pin_exact false) and the rider calls the customer.
 */
export function AddressForm({ initial, start, onSaved, onCancel }) {
  const { user } = useSession();
  const { cities } = useCities();
  const [f, setF] = useState(() => initial || { label: 'Home', contact_name: user?.name || '', contact_phone: user?.phone || '', line1: '', landmark: '', city: '', pincode: '' });
  const [sel, setSel] = useState(null);   // { franchise_id, area_id } once the customer touches the lists
  // phone location: { lat, lng, accuracy } when usable
  const [gps, setGps] = useState(() => (initial?.pin_exact ? { lat: Number(initial.lat), lng: Number(initial.lng), accuracy: initial.pin_accuracy_m, saved: true }
    : start?.label === 'Current location' && start.accuracy <= EXACT_M ? { lat: start.lat, lng: start.lng, accuracy: start.accuracy } : null));
  const [locating, setLocating] = useState(false);
  const [gpsMsg, setGpsMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  // city / area: chosen here, else from the address being edited, else from where the customer is browsing
  const from = initial ? { lat: Number(initial.lat), lng: Number(initial.lng) } : start;
  const value = sel || { franchise_id: (initial || start)?.franchise_id ?? (from && cityAt(cities, from)?.id), area_id: initial ? initial.area_id : start?.area_id };
  const city = cities?.find((c) => c.id === value.franchise_id) || null;
  const area = city?.areas.find((a) => a.id === value.area_id) || null;

  async function locate() {
    setLocating(true); setGpsMsg('');
    try {
      const p = await getPosition();
      const inCity = cityAt(cities, p);
      if (!inCity || p.accuracy > EXACT_M) {
        setGpsMsg(`Your ${p.accuracy > 1000 ? 'device' : 'phone'} gave only a rough location (about ${p.accuracy >= 1000 ? `${Math.round(p.accuracy / 1000)} km` : `${Math.round(p.accuracy)} m`} off). Try again outside or near a window, or just save: the rider will call you.`);
        return;
      }
      setGps({ lat: p.lat, lng: p.lng, accuracy: Math.round(p.accuracy) });
      if (!sel && !value.franchise_id) setSel({ franchise_id: inCity.id, area_id: null });
    } catch (e) { setGpsMsg(e.message); } finally { setLocating(false); }
  }
  // a new address asks for the phone's location straight away (the customer is usually at home)
  useEffect(() => { if (!initial && !gps && cities) locate(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [!!cities]);

  // the phone's location only counts when it is near the chosen area
  const gpsOk = gps && city && cityAt(cities, gps)?.id === city.id && (!area || area.lat == null || kmBetween(area, gps) <= NEAR_AREA_KM);

  async function save(e) {
    e.preventDefault();
    if (!city || !area) { setErr(new Error('Choose your city and area')); return; }
    setBusy(true); setErr(null);
    try {
      const point = gpsOk ? gps : { lat: Number(area.lat ?? city.center_lat), lng: Number(area.lng ?? city.center_lng) };
      const body = { ...f, city: city.name, pincode: f.pincode || area.pincode || '', area_id: area.id, lat: point.lat, lng: point.lng,
        pin_exact: !!gpsOk, pin_accuracy_m: gpsOk ? Math.round(gps.accuracy || 0) || null : null };
      const saved = initial?.id ? await api.put(`/customer/addresses/${initial.id}`, body) : await api.post('/customer/addresses', body);
      onSaved(saved);
    } catch (x) { setErr(x); } finally { setBusy(false); }
  }

  return (
    <form className="stack" onSubmit={save}>
      <CityAreaSelect cities={cities} value={value} areaRequired onChange={(c, a) => { setSel({ franchise_id: c?.id, area_id: a?.id }); if (a?.pincode) setF((x) => ({ ...x, pincode: a.pincode })); }} />
      <Input label="House no., street" required value={f.line1} onChange={set('line1')} placeholder="e.g. 4-12, Mustabad Road, Prashanth Nagar" />
      <Input label="Landmark (helps the rider)" value={f.landmark || ''} onChange={set('landmark')} placeholder="Near Venkateswara temple" />

      <div className={`alert small ${gpsOk ? 'success' : 'warn'}`}>
        <span>{gpsOk ? '✅' : '📍'}</span>
        <div className="grow">
          {locating ? <b>Getting your location…</b>
            : gpsOk ? <><b>Exact location from your phone</b>{gps.accuracy ? ` (±${gps.accuracy} m)` : ''} — the rider's map goes straight to your door.</>
            : <><b>Turn on location</b> on your phone and tap "Use my location" while you are at home, so the rider can find your door.
                {area ? ` Without it the rider comes to ${area.name} and calls you.` : ''}</>}
          {gpsMsg && !locating && <div className="mt-s">{gpsMsg}</div>}
          {gps && !gpsOk && city && !locating && <div className="mt-s">Your phone's location is not in {area ? area.name : city.name} — check the area above, or tap "Use my location" again at home.</div>}
        </div>
        {!locating && <Button type="button" size="sm" variant="secondary" onClick={locate}><Icon name="location" size={16} /> {gpsOk ? 'Update' : 'Use my location'}</Button>}
      </div>

      <div className="chips">
        {['Home', 'Work', 'Parents', 'Temple', 'Other'].map((l) => <button type="button" key={l} className={`chip ${f.label === l ? 'active' : ''}`} onClick={() => setF((x) => ({ ...x, label: l }))}>{l}</button>)}
      </div>
      <div className="form-grid">
        <Input label="Receiver name" required value={f.contact_name} onChange={set('contact_name')} />
        <Input label="Receiver mobile" required inputMode="numeric" maxLength={10} value={f.contact_phone} onChange={set('contact_phone')} />
      </div>
      <Input label="Pincode" inputMode="numeric" maxLength={6} value={f.pincode || ''} onChange={set('pincode')} placeholder={area?.pincode || '502103'} hint="Filled from your area — change it if it is different" />
      <ErrorBox error={err} />
      <div className="row">
        {onCancel && <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" className="grow" loading={busy} disabled={!city || !area}>Save address</Button>
      </div>
    </form>
  );
}
