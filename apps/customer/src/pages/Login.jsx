import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Input, ErrorBox, Segmented } from '@phoolwala/shared/ui.jsx';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { api } from '../api.js';

export default function Login() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { signIn } = useSession();
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', phone: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = mode === 'login'
        ? await api.post('/auth/customer/login', { phone: f.phone, password: f.password })
        : await api.post('/auth/customer/register', f);
      await signIn(r.token);
      nav(params.get('next') || '/', { replace: true });
    } catch (x) { setErr(x); } finally { setBusy(false); }
  }

  return (
    <div className="stack" style={{ maxWidth: 440, margin: '1rem auto' }}>
      <div className="card raised" style={{ padding: '1.6rem' }}>
        <div className="center" style={{ fontSize: '2.6rem' }}>🌺</div>
        <h1 className="center">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
        <p className="center muted">{mode === 'login' ? 'Sign in with your mobile number' : 'Order fresh flowers in under a minute'}</p>
        <div className="center mb"><Segmented value={mode} onChange={(m) => { setMode(m); setErr(null); }} options={[{ value: 'login', label: 'Sign in' }, { value: 'register', label: 'New account' }]} /></div>
        <form className="stack" onSubmit={submit}>
          {mode === 'register' && <Input label="Your name" required value={f.name} onChange={set('name')} autoComplete="name" />}
          <div className="field">
            <label htmlFor="phone">Mobile number</label>
            <div className="input-group"><span className="prefix">+91</span><input id="phone" className="input" required inputMode="numeric" maxLength={10} value={f.phone} onChange={set('phone')} autoComplete="tel-national" /></div>
          </div>
          <Input label="Password" type="password" required minLength={mode === 'register' ? 8 : 1} value={f.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} hint={mode === 'register' ? 'At least 8 characters' : undefined} />
          <ErrorBox error={err} />
          <Button size="lg" block loading={busy} type="submit">{mode === 'login' ? 'Sign in' : 'Create account'}</Button>
        </form>
      </div>
    </div>
  );
}
