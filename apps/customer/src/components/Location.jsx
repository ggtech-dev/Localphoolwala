import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal, Button, ErrorBox } from '@phoolwala/shared/ui.jsx';
import { LocationPicker } from '@phoolwala/shared/map.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { getPosition, useData } from '@phoolwala/shared/hooks.js';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { api } from '../api.js';
import { useStore } from '../store.jsx';

async function describe(p) {
  const r = await api.get(`/public/locate?lat=${p.lat}&lng=${p.lng}`);
  return r.franchise ? `Near ${r.franchise.name}` : 'Outside our cities';
}

/** First screen when no delivery location is chosen yet */
export function LocationWelcome() {
  const { setLocation } = useStore();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [pick, setPick] = useState(false);
  const [point, setPoint] = useState(null);

  async function useGps() {
    setBusy(true); setErr(null);
    try {
      const p = await getPosition();
      setLocation({ lat: p.lat, lng: p.lng, label: 'Current location', text: await describe(p) });
    } catch (e) { setErr(e); } finally { setBusy(false); }
  }

  return (
    <div className="auth">
      <div className="auth-card" style={{ width: 'min(480px, 100%)' }}>
        <div className="brand" style={{ color: "var(--brand-700)" }}><img src="/logo.svg" alt="" /> LocalPhoolwala</div>
        {!pick ? (
          <>
            <div style={{ fontSize: '4rem', textAlign: 'center', lineHeight: 1 }}>💐</div>
            <h1 className="mt">Fresh flowers from shops near you</h1>
            <p className="sub">Pooja flowers, garlands and bouquets from your local flower shops, delivered in about 30–45 minutes. <span className="te">మీ దగ్గరలోని పూల దుకాణాల నుండి.</span></p>
            <div className="stack">
              <Button size="lg" block loading={busy} onClick={useGps}><Icon name="location" /> Use my current location</Button>
              <Button size="lg" variant="secondary" block onClick={() => setPick(true)}><Icon name="map" /> Choose on the map</Button>
              <ErrorBox error={err} />
              <p className="small muted center">Already have an account? <Link to="/login">Sign in</Link> to use a saved address.</p>
            </div>
          </>
        ) : (
          <div className="stack">
            <h2>Move the map to your area</h2>
            <LocationPicker value={point} onChange={setPoint} />
            <Button size="lg" block disabled={!point} onClick={async () => setLocation({ ...point, label: 'Pinned location', text: await describe(point) })}>Show shops here</Button>
            <Button variant="ghost" onClick={() => setPick(false)}>Back</Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Change where to deliver: GPS, a saved address, or a pin on the map */
export function LocationModal({ open, onClose }) {
  const { setLocation, location } = useStore();
  const { user } = useSession();
  const [pick, setPick] = useState(false);
  const [point, setPoint] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const addrs = useData(() => (user && open ? api.get('/customer/addresses') : Promise.resolve([])), [user?.id, open]);

  const close = () => { setPick(false); setErr(null); onClose(); };
  async function gps() {
    setBusy(true); setErr(null);
    try { const p = await getPosition(); setLocation({ lat: p.lat, lng: p.lng, label: 'Current location', text: await describe(p) }); close(); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  }

  return (
    <Modal open={open} title={pick ? 'Pin your location' : 'Where should we deliver?'} onClose={close}>
      {pick ? (
        <div className="stack">
          <LocationPicker value={point || location} onChange={setPoint} />
          <Button block disabled={!point} onClick={async () => { setLocation({ ...point, label: 'Pinned location', text: await describe(point) }); close(); }}>Use this location</Button>
        </div>
      ) : (
        <div className="stack">
          <Button block loading={busy} onClick={gps}><Icon name="location" /> Use my current location</Button>
          <Button block variant="secondary" onClick={() => setPick(true)}><Icon name="map" /> Pick on the map</Button>
          <ErrorBox error={err} />
          {user && (addrs.data || []).length > 0 && (
            <>
              <div className="label mt-s">Saved addresses</div>
              <div className="card pad-0">
                {addrs.data.map((a) => (
                  <button key={a.id} className="list-item" onClick={() => { setLocation({ lat: Number(a.lat), lng: Number(a.lng), label: a.label, text: a.line1, address_id: a.id }); close(); }}>
                    <Icon name="pin" />
                    <span className="grow"><b>{a.label}</b><span className="muted small" style={{ display: 'block' }}>{a.line1}{a.landmark ? `, ${a.landmark}` : ''}</span></span>
                    {location?.address_id === a.id && <Icon name="check" style={{ color: 'var(--green-700)' }} />}
                  </button>
                ))}
              </div>
            </>
          )}
          {!user && <p className="small muted center"><Link to="/login" onClick={close}>Sign in</Link> to see your saved addresses.</p>}
        </div>
      )}
    </Modal>
  );
}
