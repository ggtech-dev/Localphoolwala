import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal, Button, ErrorBox } from '@phoolwala/shared/ui.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { getPosition, useData } from '@phoolwala/shared/hooks.js';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { useCities, CityAreaSelect, cityAt, kmBetween } from './CityArea.jsx';

/** Where the customer is: picked city (+ area), or the phone's location when it is really inside one of our cities */
export const placeOf = (city, area) => ({
  lat: Number(area?.lat ?? city.center_lat), lng: Number(area?.lng ?? city.center_lng),
  label: area?.name || city.name, text: area ? `${area.name}, ${city.name}` : `${city.name} · all areas`,
  franchise_id: city.id, area_id: area?.id ?? null, browsing: true,
});
const nearestArea = (city, p) => [...(city?.areas || [])].filter((a) => a.lat != null).sort((a, b) => kmBetween(a, p) - kmBetween(b, p))[0] || null;
const TOO_ROUGH_M = 2000;   // computers guess from the internet connection: often kilometres off

/** "Use my current location": accepted only when it is inside one of our cities and reasonably exact */
function useGpsPick(cities, onPlace) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  async function run() {
    setBusy(true); setMsg(null);
    try {
      const p = await getPosition();
      const city = cityAt(cities, p);
      const names = (cities || []).map((c) => c.name).join(' and ');
      if (!city || p.accuracy > TOO_ROUGH_M) {
        setMsg(`This device could not find your exact location${p.accuracy ? ` (it is off by about ${Math.round(p.accuracy / 1000)} km)` : ''}. Computers often guess wrong. Please choose your city${names ? ` (${names})` : ''} and area above.`);
        return;
      }
      const area = nearestArea(city, p);
      onPlace({ lat: p.lat, lng: p.lng, label: 'Current location', text: area ? `Near ${area.name}, ${city.name}` : `Near ${city.name}`, franchise_id: city.id, area_id: area?.id ?? null, accuracy: p.accuracy });
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  }
  return { run, busy, msg };
}

/** First screen when no delivery location is chosen yet: a real shop front, not a bare form.
 *  The customer picks the city (and area) from a list; a phone can also use its location. No map. */
const WELCOME_SLUGS = ['marigold-banti-loose', 'jasmine-malle-string', 'lotus-tamara', 'rose-petals-pack'];
export function LocationWelcome() {
  const { setLocation } = useStore();
  const { cities, error } = useCities();
  const [sel, setSel] = useState({});
  const gps = useGpsPick(cities, setLocation);
  const catalog = useData(() => api.get('/public/catalog'), []);
  const photos = (() => {
    const all = (catalog.data?.products || []).filter((p) => p.department === 'flowers' && /^\/uploads\//.test(p.image_url || ''));
    const chosen = WELCOME_SLUGS.map((x) => all.find((p) => p.slug === x)).filter(Boolean);
    return (chosen.length >= 3 ? chosen : all).slice(0, 4);
  })();
  const city = cities?.find((c) => c.id === sel.franchise_id);
  const area = city?.areas.find((a) => a.id === sel.area_id) || null;

  return (
    <div className="welcome">
      <div className="welcome-toran" aria-hidden="true" />
      <div className="welcome-inner">
        <div className="welcome-copy">
          <div className="welcome-brand"><img src="/logo.svg" alt="" /> LocalPhoolwala</div>
          <h1>Fresh flowers, fruits & pooja samagri from shops near you</h1>
          <p className="welcome-te">మీ దగ్గరలోని దుకాణాల నుండి తాజా పూలు, పండ్లు, పూజ సామాగ్రి</p>
          <ul className="welcome-points">
            <li><Icon name="shield" size={16} /> Verified local shops</li>
            <li><Icon name="flower" size={16} /> Fresh every morning</li>
            <li><Icon name="wallet" size={16} /> Cash or UPI on delivery</li>
          </ul>
          <form className="welcome-actions" onSubmit={(e) => { e.preventDefault(); if (city) setLocation(placeOf(city, area)); }}>
            <CityAreaSelect cities={cities} value={sel} onChange={(c, a) => setSel({ franchise_id: c?.id, area_id: a?.id })} />
            <Button size="lg" block disabled={!city}>Show shops{city ? ` in ${area ? area.name : city.name}` : ''}</Button>
            <div className="welcome-or"><span>or</span></div>
            <Button type="button" size="lg" variant="secondary" block loading={gps.busy} disabled={!cities} onClick={gps.run}><Icon name="location" /> Use my current location</Button>
            {gps.msg && <div className="alert warn small"><span>📍</span><div>{gps.msg}</div></div>}
            <ErrorBox error={error} />
          </form>
          <p className="welcome-signin">Already have an account? <Link to="/login">Sign in</Link> to use a saved address.</p>
        </div>
        {photos.length > 0 && (
          <div className="welcome-photos" aria-hidden="true">
            {photos.map((p, i) => <img key={p.id} className={`wp wp-${i}`} src={p.image_url} alt="" />)}
          </div>
        )}
      </div>
    </div>
  );
}

/** Change where to deliver: city → area, the phone's location, or a saved address (no map) */
export function LocationModal({ open, onClose }) {
  const { setLocation, location } = useStore();
  const { user } = useSession();
  const { cities } = useCities();
  const [sel, setSel] = useState(null);
  const value = sel || { franchise_id: location?.franchise_id, area_id: location?.area_id };
  const addrs = useData(() => (user && open ? api.get('/customer/addresses') : Promise.resolve([])), [user?.id, open]);
  const close = () => { setSel(null); onClose(); };
  const gps = useGpsPick(cities, (pl) => { setLocation(pl); close(); });
  const city = cities?.find((c) => c.id === value.franchise_id);
  const area = city?.areas.find((a) => a.id === value.area_id) || null;

  return (
    <Modal open={open} title="Where should we deliver?" onClose={close}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (city) { setLocation(placeOf(city, area)); close(); } }}>
        <CityAreaSelect cities={cities} value={value} onChange={(c, a) => setSel({ franchise_id: c?.id, area_id: a?.id })} />
        <Button block disabled={!city}>Show shops{city ? ` in ${area ? area.name : city.name}` : ''}</Button>
        <div className="welcome-or"><span>or</span></div>
        <Button type="button" block variant="secondary" loading={gps.busy} disabled={!cities} onClick={gps.run}><Icon name="location" /> Use my current location</Button>
        {gps.msg && <div className="alert warn small"><span>📍</span><div>{gps.msg}</div></div>}
        {user && (addrs.data || []).length > 0 && (
          <>
            <div className="label mt-s">Saved addresses</div>
            <div className="card pad-0">
              {addrs.data.map((a) => (
                <button type="button" key={a.id} className="list-item" onClick={() => { setLocation({ lat: Number(a.lat), lng: Number(a.lng), label: a.label, text: a.line1, address_id: a.id, area_id: a.area_id, franchise_id: cityAt(cities, { lat: Number(a.lat), lng: Number(a.lng) })?.id }); close(); }}>
                  <Icon name="pin" />
                  <span className="grow"><b>{a.label}</b><span className="muted small" style={{ display: 'block' }}>{a.line1}{a.landmark ? `, ${a.landmark}` : ''}{a.area_name ? ` · ${a.area_name}` : ''}</span></span>
                  {location?.address_id === a.id && <Icon name="check" style={{ color: 'var(--green-700)' }} />}
                </button>
              ))}
            </div>
          </>
        )}
        {!user && <p className="small muted center"><Link to="/login" onClick={close}>Sign in</Link> to see your saved addresses.</p>}
      </form>
    </Modal>
  );
}
