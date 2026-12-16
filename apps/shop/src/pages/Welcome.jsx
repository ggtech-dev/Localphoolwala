import { useEffect, useState } from 'react';
import { Button, Input, ErrorBox, Segmented } from '@phoolwala/shared/ui.jsx';
import { LocationPicker } from '@phoolwala/shared/map.jsx';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { api } from '../api.js';
import { InstallAppButton } from '@phoolwala/shared/pwa.jsx';
import { useT, tr, LangSwitch } from '@phoolwala/shared/i18n.jsx';

export default function Welcome() {
  const [mode, setMode] = useState(() => (new URLSearchParams(window.location.search).has('join') ? 'register' : 'login'));
  return (
    <div className="auth">
      <div className={`auth-card ${mode === 'register' ? 'wide' : ''}`}>
        <div className="brand"><img src="/logo.svg" alt="" /> LocalPhoolwala <span className="badge green">{tr('Shop Partner')}</span></div>
        <div className="center mb"><Segmented value={mode} onChange={setMode} options={[{ value: 'login', label: tr('Sign in') }, { value: 'register', label: tr('Register my shop') }]} /></div>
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
      try { const r = await api.post('/auth/shop/login', f); await signIn(r.token); } catch (x) { setErr(x); } finally { setBusy(false); }
    }}>
      <h1>{tr('Welcome back')}</h1>
      <p className="sub">{tr('Receive orders from customers near your shop')}</p>
      <div className="field"><label htmlFor="login-phone">{tr('Registered mobile number')}</label>
        <div className="input-group"><span className="prefix">+91</span><input id="login-phone" className="input" inputMode="numeric" maxLength={10} required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div></div>
      <Input label={tr('Password')} type="password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      <ErrorBox error={err} />
      <Button size="lg" block loading={busy}>{tr('Sign in')}</Button>
    </form>
  );
}

const EMPTY = { shop_type: '', shop_name: '', owner_name: '', phone: '', password: '', email: '', address_line: '', landmark: '', pincode: '', opens_at: '06:00', closes_at: '21:00',
  gstin: '', trade_licence_no: '', bank_account_name: '', bank_account_no: '', bank_ifsc: '', upi_id: '' };

function Register() {
  const { signIn } = useSession();
  const [step, setStep] = useState(0);
  const [f, setF] = useState(EMPTY);
  const [pt, setPt] = useState(null);
  const [city, setCity] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    if (!pt) return undefined;
    const t = setTimeout(() => api.get(`/public/locate?lat=${pt.lat}&lng=${pt.lng}`).then((r) => setCity(r.franchise)).catch(() => {}), 400);
    return () => clearTimeout(t);
  }, [pt]);

  const next = (e) => {
    e.preventDefault(); setErr(null);
    if (step === 0 && !f.shop_type) { setErr(new Error(tr('Choose what your shop sells: flowers, fruits or pooja items'))); return; }
    setStep((s) => s + 1);
  };
  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { const r = await api.post('/auth/shop/register', { ...f, ...pt }); await signIn(r.token); } catch (x) { setErr(x); } finally { setBusy(false); }
  }

  return (
    <div className="stack">
      <div className="wizard-steps">{[0, 1, 2].map((i) => <div key={i} className={i <= step ? 'on' : ''} />)}</div>
      {step === 0 && (
        <form className="stack" onSubmit={next}>
          <h2>1. {tr('Shop and owner')}</h2>
          <div className="field">
            <span className="label" id="type-label">{tr('What does your shop sell?')}</span>
            <div className="type-pick" role="radiogroup" aria-labelledby="type-label">
              {[
                { v: 'flowers', icon: '🌸', t: tr('Flower shop'), s: tr('Loose flowers, garlands, bouquets, pooja flowers') },
                { v: 'fruits', icon: '🍎', t: tr('Fruit shop'), s: tr('Daily & seasonal fruits, pooja fruits, gift baskets') },
                { v: 'pooja', icon: '🪔', t: tr('Pooja store'), s: tr('Kumkum, camphor, agarbatti, oil, lamps, idols, vratham kits') },
              ].map((o) => (
                <button key={o.v} type="button" role="radio" aria-checked={f.shop_type === o.v} className={`type-option ${f.shop_type === o.v ? 'on' : ''}`}
                  onClick={() => setF((x) => ({ ...x, shop_type: o.v }))}>
                  <span className="type-icon" aria-hidden="true">{o.icon}</span>
                  <span><b>{o.t}</b><small>{o.s}</small></span>
                </button>
              ))}
            </div>
            <span className="hint">{tr('After approval you pick what you sell from our list and set your own prices.')}</span>
          </div>
          <div className="form-grid">
            <Input label={tr('Shop name')} required value={f.shop_name} onChange={set('shop_name')} placeholder={{ fruits: 'Sri Venkateswara Fruits', pooja: 'Sri Durga Pooja Stores' }[f.shop_type] || 'Sri Lakshmi Flower Shop'} />
            <Input label={tr('Owner name')} required value={f.owner_name} onChange={set('owner_name')} />
          </div>
          <div className="form-grid">
            <div className="field"><label htmlFor="reg-phone">{tr('Mobile number (login)')}</label><div className="input-group"><span className="prefix">+91</span><input id="reg-phone" className="input" inputMode="numeric" maxLength={10} required pattern="[6-9][0-9]{9}" value={f.phone} onChange={set('phone')} /></div></div>
            <Input label={tr('Password')} type="password" required minLength={8} value={f.password} onChange={set('password')} hint={tr('At least 8 characters')} />
          </div>
          <Input label={tr('Email (optional)')} type="email" value={f.email} onChange={set('email')} />
          <ErrorBox error={err} />
          <Button size="lg" block>{tr('Next: shop location')}</Button>
        </form>
      )}
      {step === 1 && (
        <form className="stack" onSubmit={next}>
          <h2>2. {tr('Where is your shop?')}</h2>
          <p className="muted small" style={{ marginTop: '-.4rem' }}>{tr('Stand inside your shop and tap “Use my location”, or move the map. Customers within a few km will see your shop.')}</p>
          <LocationPicker value={pt} onChange={setPt} autoLocate />
          {city === null && <div className="alert warn small"><span>📍</span><div>{tr('LocalPhoolwala has not started here yet. You can still register; we will contact you when we launch.')}</div></div>}
          {city && <div className="alert success small"><span>✅</span><div>{tr('Your shop will join')} <b>LocalPhoolwala {city.name}</b>.</div></div>}
          <Input label={tr('Shop address')} required value={f.address_line} onChange={set('address_line')} placeholder="Shop no. 12, Old Bus Stand Road" />
          <div className="form-grid">
            <Input label={tr('Landmark')} value={f.landmark} onChange={set('landmark')} placeholder="Opp. Hanuman temple" />
            <Input label={tr('Pincode')} required inputMode="numeric" maxLength={6} value={f.pincode} onChange={set('pincode')} />
          </div>
          <div className="row"><Button type="button" variant="secondary" onClick={() => setStep(0)}>{tr('Back')}</Button><Button className="grow" disabled={!pt}>{tr('Next: business details')}</Button></div>
        </form>
      )}
      {step === 2 && (
        <form className="stack" onSubmit={submit}>
          <h2>3. {tr('Business and payment details')}</h2>
          <div className="form-grid">
            <Input label={tr('Opens at')} type="time" value={f.opens_at} onChange={set('opens_at')} />
            <Input label={tr('Closes at')} type="time" value={f.closes_at} onChange={set('closes_at')} />
          </div>
          <div className="form-grid">
            <Input label={tr('Trade licence no.')} value={f.trade_licence_no} onChange={set('trade_licence_no')} />
            <Input label={tr('GSTIN (if registered)')} value={f.gstin} onChange={set('gstin')} />
          </div>
          <p className="label" style={{ margin: '.4rem 0 -.3rem' }}>{tr('Where should we pay you?')}</p>
          <div className="form-grid">
            <Input label={tr('Account holder name')} value={f.bank_account_name} onChange={set('bank_account_name')} />
            <Input label={tr('Account number')} inputMode="numeric" value={f.bank_account_no} onChange={set('bank_account_no')} />
            <Input label={tr('IFSC')} value={f.bank_ifsc} onChange={set('bank_ifsc')} placeholder="SBIN0001234" />
            <Input label={tr('UPI ID')} value={f.upi_id} onChange={set('upi_id')} placeholder="name@upi" />
          </div>
          <ErrorBox error={err} />
          <div className="row"><Button type="button" variant="secondary" onClick={() => setStep(1)}>{tr('Back')}</Button><Button className="grow" size="lg" loading={busy}>{tr('Submit for approval')}</Button></div>
          <p className="tiny muted center">{tr('After you submit, upload your licence and ID. The city team checks them and approves your shop, usually within a day.')}</p>
        </form>
      )}
    </div>
  );
}
