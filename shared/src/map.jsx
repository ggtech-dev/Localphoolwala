import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { getPosition } from './hooks.js';
import { Icon } from './icons.jsx';
import { tr } from './i18n.jsx';

// OpenStreetMap tiles (free, attribution required). For heavy production traffic use a paid tile provider here.
const TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

const EMOJI = { shop: '🌸', drop: '🏠', agent: '🛵', idle: '🛵', busy: '🛵', closed: '🌸', me: '📍' };
function pinIcon(kind) {
  return L.divIcon({ className: '', html: `<div class="pin ${kind}"><span>${EMOJI[kind] || '📍'}</span></div>`, iconSize: [36, 36], iconAnchor: kind === 'agent' || kind === 'idle' || kind === 'busy' ? [18, 18] : [18, 36], popupAnchor: [0, -30] });
}

/**
 * <MapView markers={[{ id, lat, lng, kind: 'shop'|'drop'|'agent'|'idle'|'busy'|'closed', popup: 'text' }]} route />
 * Fits all markers in view; re-fits when the set of markers changes; moves markers smoothly on updates.
 */
export function MapView({ markers = [], className = '', route = false, center, zoom = 14 }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const line = useRef(null);
  const fittedKey = useRef('');

  useEffect(() => {
    map.current = L.map(el.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
    L.tileLayer(TILES, { attribution: ATTR, maxZoom: 19 }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    map.current.setView(center ? [center.lat, center.lng] : [18.1018, 78.852], zoom);
    return () => { const m = map.current; map.current = null; m.off(); m.stop(); m.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!map.current) return;
    const pts = markers.filter((m) => m.lat != null && m.lng != null);
    layer.current.clearLayers();
    for (const m of pts) {
      const mk = L.marker([Number(m.lat), Number(m.lng)], { icon: pinIcon(m.kind), title: m.title || '' }).addTo(layer.current);
      if (m.popup) mk.bindPopup(m.popup);
    }
    if (line.current) { line.current.remove(); line.current = null; }
    if (route && pts.length >= 2) {
      line.current = L.polyline(pts.map((m) => [Number(m.lat), Number(m.lng)]), { color: '#c2410c', weight: 3, dashArray: '6 8', opacity: 0.8 }).addTo(map.current);
    }
    const key = pts.map((m) => m.id ?? m.kind).join('|');
    if (pts.length && key !== fittedKey.current) {
      fittedKey.current = key;
      // no animation: a page change in the middle of an animated zoom made Leaflet crash ("_leaflet_pos")
      if (pts.length === 1) map.current.setView([Number(pts[0].lat), Number(pts[0].lng)], 15, { animate: false });
      else map.current.fitBounds(L.latLngBounds(pts.map((m) => [Number(m.lat), Number(m.lng)])), { padding: [36, 36], maxZoom: 16, animate: false });
    }
  }, [markers, route]);

  return <div ref={el} className={`map ${className}`} />;
}

/**
 * Drag the map under a fixed centre pin to choose a point. "Use my location" jumps to GPS.
 * value: { lat, lng } | null — onChange({ lat, lng })
 */
export function LocationPicker({ value, onChange, className = 'tall', autoLocate = false, zoom }) {
  const el = useRef(null);
  const map = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [acc, setAcc] = useState(null);   // GPS accuracy in metres after "Use my location"
  const cb = useRef(onChange);
  cb.current = onChange;

  useEffect(() => {
    const start = value?.lat ? [value.lat, value.lng] : [18.1018, 78.852];
    map.current = L.map(el.current, { zoomControl: true, scrollWheelZoom: true }).setView(start, zoom ?? (value?.lat ? 17 : 14));
    L.tileLayer(TILES, { attribution: ATTR, maxZoom: 19 }).addTo(map.current);
    map.current.on('moveend', () => {
      const c = map.current.getCenter();
      cb.current({ lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) });
    });
    if (!value?.lat) cb.current({ lat: start[0], lng: start[1] });
    if (autoLocate) locate();   // a new address starts at the phone's GPS, not the city centre
    return () => { const m = map.current; map.current = null; m.off(); m.stop(); m.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function locate() {
    setBusy(true); setErr('');
    try {
      const p = await getPosition();
      setAcc(p.accuracy ?? null);
      map.current?.setView([p.lat, p.lng], p.accuracy > 300 ? 15 : 18);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <div className="stack" style={{ gap: '.5rem' }}>
      <div style={{ position: 'relative' }}>
        <div ref={el} className={`map ${className}`} />
        <div className="picker-pin">📍</div>
        <button type="button" className="btn sm secondary" onClick={locate} style={{ position: 'absolute', right: 10, bottom: 10, zIndex: 500 }}>
          {busy ? <span className="spinner sm" /> : <Icon name="location" size={16} />} {tr('Use my location')}
        </button>
      </div>
      {err ? <div className="small" style={{ color: 'var(--red-700)' }}>{err}</div>
        : acc > 100 ? <div className="small" style={{ color: 'var(--gold-700)', fontWeight: 600 }}>⚠️ {tr('Your location is only approximate (±{m} m). Zoom in and move the map so the pin sits exactly on your door.', { m: Math.round(acc) })}</div>
        : <div className="hint small muted">{tr('Move the map so the pin sits exactly on the door.')}</div>}
    </div>
  );
}

/** Google Maps directions link (opens the phone's maps app) */
export const directionsUrl = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=two-wheeler&dir_action=navigate`;
