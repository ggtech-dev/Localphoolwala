import { useState } from 'react';
import { Button, Input, ErrorBox, Segmented, Select } from '@phoolwala/shared/ui.jsx';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { getPosition } from '@phoolwala/shared/hooks.js';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { api } from '../api.js';
import { InstallAppButton } from '@phoolwala/shared/pwa.jsx';
import { useT, tr, LangSwitch } from '@phoolwala/shared/i18n.jsx';

export default function Welcome() {
  const [mode, setMode] = useState(() => (new URLSearchParams(window.location.search).has('join') ? 'register' : 'login'));
  return (
    <div className="auth">
      <div className={`auth-card ${mode === 'register' ? 'wide' : ''}`}>
        <div className="brand"><img src="/logo.svg" alt="" /> LocalPhoolwala <span className="badge blue">{tr('Delivery Partner')}</span></div>
        <div className="center mb"><Segmented value={mode} onChange={setMode} options={[{ value: 'login', label: tr('Sign in') }, { value: 'register', label: tr('Join as partner') }]} /></div>
        {mode === 'login' ? <SignIn /> : <Register />}
        <InstallAppButton label={tr('Download the app')} />
        <div className="center mt-s"><LangSwitch /></div>
      </div>
    </div>
  );
}

function SignIn() {
  const { signIn } = useSession();
  const [f, setF] = useState({ phone: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      try { const r = await api.post('/auth/agent/login', f); await signIn(r.token); } catch (x) { setErr(x); } finally { setBusy(false); }
    }}>
      <h1>{tr('Ready to ride?')}</h1>
      <p className="sub">{tr('Deliver flowers in your town and earn per delivery')}</p>
      <div className="field"><label htmlFor="login-phone">{tr('Mobile number')}</label><div className="input-group"><span className="prefix">+91</span><input id="login-phone" className="input" inputMode="numeric" maxLength={10} required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div></div>
      <Input label={tr('Password')} type="password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      <ErrorBox error={err} />
      <Button size="lg" block loading={busy}>{tr('Sign in')}</Button>
    </form>
  );
}

function Register() {
  const { signIn } = useSession();
  const [f, setF] = useState({ name: '', phone: '', password: '', vehicle_type: 'bike', vehicle_number: '', driving_licence_no: '', aadhaar_last4: '', bank_account_name: '', bank_account_no: '', bank_ifsc: '', upi_id: '' });
  const [pt, setPt] = useState(null);
  const [city, setCity] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function locate() {
    setErr(null);
    try {
      const p = await getPosition(); setPt(p);
      const r = await api.get(`/public/locate?lat=${p.lat}&lng=${p.lng}`); setCity(r.franchise);
    } catch (x) { setErr(x); }
  }

  return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      try { const r = await api.post('/auth/agent/register', { ...f, lat: pt.lat, lng: pt.lng }); await signIn(r.token); } catch (x) { setErr(x); } finally { setBusy(false); }
    }}>
      <h2>{tr('Your details')}</h2>
      <div className="form-grid">
        <Input label={tr('Full name (as on licence)')} required value={f.name} onChange={set('name')} />
        <div className="field"><label htmlFor="reg-phone">{tr('Mobile number (login)')}</label><div className="input-group"><span className="prefix">+91</span><input id="reg-phone" className="input" inputMode="numeric" maxLength={10} required pattern="[6-9][0-9]{9}" value={f.phone} onChange={set('phone')} /></div></div>
        <Input label={tr('Password')} type="password" required minLength={8} value={f.password} onChange={set('password')} hint={tr('At least 8 characters')} />
        <Input label={tr('Aadhaar (last 4 digits)')} required inputMode="numeric" maxLength={4} pattern="[0-9]{4}" value={f.aadhaar_last4} onChange={set('aadhaar_last4')} />
      </div>
      <h2 className="mt-s">{tr('Vehicle')}</h2>
      <div className="form-grid">
        <Select label={tr('Vehicle type')} value={f.vehicle_type} onChange={set('vehicle_type')} options={[{ value: 'bike', label: tr('Motorbike') }, { value: 'scooter', label: tr('Scooter') }, { value: 'ev_scooter', label: tr('Electric scooter') }, { value: 'cycle', label: tr('Bicycle') }]} />
        {f.vehicle_type !== 'cycle' && <Input label={tr('Vehicle number')} required value={f.vehicle_number} onChange={set('vehicle_number')} placeholder="TS 36 AB 1234" />}
        {f.vehicle_type !== 'cycle' && <Input label={tr('Driving licence no.')} required value={f.driving_licence_no} onChange={set('driving_licence_no')} />}
      </div>
      <h2 className="mt-s">{tr('Your city')}</h2>
      <Button type="button" variant={pt ? 'soft' : 'secondary'} onClick={locate}><Icon name="location" size={16} /> {pt ? tr('Location captured') : tr('Use my current location')}</Button>
      {city === null && <div className="alert warn small"><span>📍</span><div>{tr('LocalPhoolwala has not started in your area yet.')}</div></div>}
      {city && <div className="alert success small"><span>✅</span><div>{tr('You will deliver for')} <b>LocalPhoolwala {city.name}</b>.</div></div>}
      <h2 className="mt-s">{tr('Payment details')}</h2>
      <div className="form-grid">
        <Input label={tr('Account holder')} value={f.bank_account_name} onChange={set('bank_account_name')} />
        <Input label={tr('Account number')} inputMode="numeric" value={f.bank_account_no} onChange={set('bank_account_no')} />
        <Input label={tr('IFSC')} value={f.bank_ifsc} onChange={set('bank_ifsc')} />
        <Input label={tr('UPI ID')} value={f.upi_id} onChange={set('upi_id')} />
      </div>
      <ErrorBox error={err} />
      <Button size="lg" block loading={busy} disabled={!pt}>{tr('Submit application')}</Button>
      <p className="tiny muted center">{tr('Next: upload your photo, licence and ID. The city team verifies them before your first ride.')}</p>
    </form>
  );
}
