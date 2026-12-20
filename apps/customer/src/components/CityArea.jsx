import { Select } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { api } from '../api.js';

/** Our cities with their areas (from the city admins): [{ id, name, center_lat, center_lng, service_radius_km, areas: [{ id, name, pincode, lat, lng }] }] */
export function useCities() {
  const st = useData(() => api.get('/public/areas'), []);
  return { cities: st.data?.cities || null, error: st.error };
}

/** km between two points */
export function kmBetween(a, b) {
  const R = 6371, r = (d) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Which of our cities a point is in (null = outside) */
export function cityAt(cities, p) {
  return (cities || []).find((c) => kmBetween({ lat: c.center_lat, lng: c.center_lng }, p) <= Number(c.service_radius_km || 15)) || null;
}

/** City → area dropdowns. value: { franchise_id, area_id }; onChange(city, area|null) */
export function CityAreaSelect({ cities, value, onChange, areaRequired = false, areaLabel = 'Your area' }) {
  const city = (cities || []).find((c) => String(c.id) === String(value?.franchise_id)) || null;
  const pickCity = (e) => {
    const c = cities.find((x) => String(x.id) === e.target.value) || null;
    onChange(c, null);
  };
  const pickArea = (e) => onChange(city, city?.areas.find((a) => String(a.id) === e.target.value) || null);
  return (
    <div className="form-grid">
      <Select label="Your city" required value={city ? String(city.id) : ''} onChange={pickCity}
        options={[{ value: '', label: cities ? 'Choose your city' : 'Loading…' }, ...(cities || []).map((c) => ({ value: String(c.id), label: c.name }))]} />
      <Select label={areaLabel} required={areaRequired} disabled={!city} value={value?.area_id ? String(value.area_id) : ''} onChange={pickArea}
        options={[{ value: '', label: !city ? 'Choose the city first' : areaRequired ? 'Choose your area' : 'All areas' }, ...(city?.areas || []).map((a) => ({ value: String(a.id), label: a.name }))]} />
    </div>
  );
}
