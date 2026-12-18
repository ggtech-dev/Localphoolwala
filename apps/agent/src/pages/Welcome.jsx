import { useEffect, useState } from 'react';
import { Button, Input, ErrorBox, Segmented, Select } from '@phoolwala/shared/ui.jsx';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { getPosition } from '@phoolwala/shared/hooks.js';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { api } from '../api.js';
import { shrinkImage } from '@phoolwala/shared/image.js';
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
  const [cities, setCities] = useState(null);
  const [docs, setDocs] = useState({});   // { photo, licence, rc, id_proof }: files picked on this form, sent right after sign-up
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  // the rider picks the city (no map); the live location comes from the phone when they go online
  useEffect(() => { api.get('/public/franchises').then((r) => { setCities(r); if (r.length === 1) setF((x) => ({ ...x, franchise_id: String(r[0].id) })); }).catch(setErr); }, []);
  const city = cities?.find((c) => String(c.id) === String(f.franchise_id));

  return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      let r;
      try { r = await api.post('/auth/agent/register', { ...f, franchise_id: Number(f.franchise_id) }); } catch (x) { setErr(x); setBusy(false); return; }
      // the account exists now: send the photos with its token (any that fail can be uploaded again from Profile)
      for (const [kind, file] of Object.entries(docs)) {
        if (!file || (['licence', 'rc'].includes(kind) && f.vehicle_type === 'cycle')) continue;
        const fd = new FormData(); fd.append('file', await shrinkImage(file));
        await fetch(`/api/agent/me/files/${kind}`, { method: 'POST', headers: { authorization: `Bearer ${r.token}` }, body: fd }).catch(() => {});
      }
      await signIn(r.token); setBusy(false);
    }}>
      <h2>{tr('Your details')}</h2>
      <div className="form-grid">
        <Input label={tr('Full name')} required value={f.name} onChange={set('name')} />
        <div className="field"><label htmlFor="reg-phone">{tr('Mobile number (login)')}</label><div className="input-group"><span className="prefix">+91</span><input id="reg-phone" className="input" inputMode="numeric" maxLength={10} required pattern="[6-9][0-9]{9}" value={f.phone} onChange={set('phone')} /></div></div>
        <Input label={tr('Password')} type="password" required minLength={4} value={f.password} onChange={set('password')} hint={tr('At least 4 characters')} />
        <Input label={tr('Aadhaar (last 4 digits)')} inputMode="numeric" value={f.aadhaar_last4} onChange={set('aadhaar_last4')} />
      </div>
      <h2 className="mt-s">{tr('Vehicle')}</h2>
      <div className="form-grid">
        <Select label={tr('Vehicle type')} value={f.vehicle_type} onChange={set('vehicle_type')} options={[{ value: 'bike', label: tr('Motorbike') }, { value: 'scooter', label: tr('Scooter') }, { value: 'ev_scooter', label: tr('Electric scooter') }, { value: 'cycle', label: tr('Bicycle') }]} />
        {f.vehicle_type !== 'cycle' && <Input label={tr('Vehicle number')} value={f.vehicle_number} onChange={set('vehicle_number')} placeholder="TS 36 AB 1234" />}
        {f.vehicle_type !== 'cycle' && <Input label={tr('Driving licence no.')} value={f.driving_licence_no} onChange={set('driving_licence_no')} />}
      </div>
      <h2 className="mt-s">{tr('Photos for verification')}</h2>
      <p className="small muted" style={{ margin: 0 }}>{tr('Take a clear photo with your phone camera, or choose one from the gallery. The city team checks them before your first ride.')}</p>
      <div className="doc-picks">
        <DocPick label={tr('Your photo')} hint={tr('Customers see it when you deliver')} accept="image/*" file={docs.photo} onFile={(x) => setDocs((d) => ({ ...d, photo: x }))} />
        {f.vehicle_type !== 'cycle' && <DocPick label={tr('Driving licence photo')} accept="image/*,application/pdf" file={docs.licence} onFile={(x) => setDocs((d) => ({ ...d, licence: x }))} />}
        {f.vehicle_type !== 'cycle' && <DocPick label={tr('Vehicle RC photo')} accept="image/*,application/pdf" file={docs.rc} onFile={(x) => setDocs((d) => ({ ...d, rc: x }))} />}
        <DocPick label={tr('Aadhaar card photo')} accept="image/*,application/pdf" file={docs.id_proof} onFile={(x) => setDocs((d) => ({ ...d, id_proof: x }))} />
      </div>
      <h2 className="mt-s">{tr('Your city')}</h2>
      <Select label={tr('City')} required value={f.franchise_id || ''} onChange={set('franchise_id')}
        options={[{ value: '', label: cities ? tr('Choose city') : tr('Loading…') }, ...(cities || []).map((c) => ({ value: String(c.id), label: c.name }))]} />
      {city && <div className="alert success small"><span>✅</span><div>{tr('You will deliver for')} <b>LocalPhoolwala {city.name}</b>.</div></div>}
      <h2 className="mt-s">{tr('Payment details')}</h2>
      <div className="form-grid">
        <Input label={tr('Account holder')} value={f.bank_account_name} onChange={set('bank_account_name')} />
        <Input label={tr('Account number')} inputMode="numeric" value={f.bank_account_no} onChange={set('bank_account_no')} />
        <Input label={tr('IFSC')} value={f.bank_ifsc} onChange={set('bank_ifsc')} />
        <Input label={tr('UPI ID')} value={f.upi_id} onChange={set('upi_id')} />
      </div>
      <ErrorBox error={err} />
      <Button size="lg" block loading={busy} disabled={!f.franchise_id}>{tr('Submit application')}</Button>
      <p className="tiny muted center">{tr('The city team verifies your details and photos before your first ride. Missing photos can be added later in Profile.')}</p>
    </form>
  );
}

/** One photo / document picker on the sign-up form, with a small preview */
function DocPick({ label, hint, accept, file, onFile }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) { setUrl(null); return undefined; }
    const u = URL.createObjectURL(file); setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return (
    <div className={`doc-pick ${file ? 'done' : ''}`}>
      <div className="doc-thumb">{url ? <img src={url} alt="" /> : file ? <Icon name="file" /> : <Icon name="upload" />}</div>
      <div className="grow" style={{ minWidth: 0 }}>
        <b>{label}</b>
        <div className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file ? `✓ ${file.name}` : hint || tr('Not added yet')}</div>
      </div>
      <label className="btn secondary sm" style={{ cursor: 'pointer' }}>
        {file ? tr('Change') : tr('Add photo')}
        <input type="file" accept={accept} hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) onFile(x); }} />
      </label>
      {file && <button type="button" className="link-btn small" onClick={() => onFile(null)} aria-label={`${tr('Remove')} ${label}`}>✕</button>}
    </div>
  );
}
