import { useState } from 'react';
import { Button, Input, ErrorBox } from '@phoolwala/shared/ui.jsx';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { api } from '../api.js';

export default function SignIn() {
  const { signIn } = useSession();
  const [f, setF] = useState({ email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  return (
    <div className="auth">
      <form className="auth-card stack" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try { const r = await api.post('/auth/admin/login', f); await signIn(r.token); } catch (x) { setErr(x); } finally { setBusy(false); }
      }}>
        <div className="brand"><img src="/logo.svg" alt="" /> LocalPhoolwala</div>
        <h1>City Admin</h1>
        <p className="sub">Run shops, delivery partners and orders for your franchise city</p>
        <Input label="Work email" type="email" required autoComplete="username" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <Input label="Password" type="password" required autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <ErrorBox error={err} />
        <Button size="lg" block loading={busy}>Sign in</Button>
        <p className="tiny muted center">Accounts are created by LocalPhoolwala head office.</p>
      </form>
    </div>
  );
}
