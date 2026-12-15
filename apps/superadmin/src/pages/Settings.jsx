import { useState } from 'react';
import { Async, Button, Input, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle, useSession } from '@phoolwala/shared/shell.jsx';
import { fmtDateTime } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

const LABEL = {
  shop_accept_timeout_minutes: ['Shop must accept within', 'minutes, or the order is cancelled automatically'],
  agent_offer_seconds: ['Partner offer lasts', 'seconds before moving to the next partners'],
  agent_offer_batch_size: ['Offer to the nearest', 'partners at a time'],
  agent_location_fresh_minutes: ['Partner location counts if newer than', 'minutes'],
  agent_speed_kmph: ['Average riding speed for time estimates', 'km/h'],
  support_phone: ['Customer support phone', ''],
};

export default function Settings() {
  useTitle('Platform settings');
  const st = useData(() => api.get('/super/settings'), []);
  const { user } = useSession();
  return (
    <div className="two-col">
      <div className="card stack">
        <div className="card-head"><h3>Dispatch and timing</h3></div>
        <p className="small muted" style={{ margin: 0 }}>These apply to every city. Fees are set per city under “Cities & fees”.</p>
        <Async state={st}>{(rows) => rows.map((r) => <SettingRow key={r.key} row={r} onSaved={st.reload} />)}</Async>
      </div>
      <div className="card"><ChangePassword email={user.email} /></div>
    </div>
  );
}

function SettingRow({ row, onSaved }) {
  const [v, setV] = useState(String(row.value).replace(/^"|"$/g, ''));
  const [run, busy] = useAction();
  const [label, unit] = LABEL[row.key] || [row.key, ''];
  const changed = v !== String(row.value).replace(/^"|"$/g, '');
  return (
    <div className="row wrap between" style={{ borderTop: '1px solid var(--line-2)', paddingTop: '.8rem' }}>
      <div className="grow" style={{ minWidth: 220 }}>
        <div className="strong">{label}</div>
        <div className="tiny muted">{row.description || unit} · updated {fmtDateTime(row.updated_at)}</div>
      </div>
      <div className="row">
        <input className="input" style={{ width: row.key === 'support_phone' ? 180 : 90 }} value={v} onChange={(e) => setV(e.target.value)} aria-label={label} />
        <span className="small muted nowrap">{row.key === 'support_phone' ? '' : unit.split(' ')[0]}</span>
        <Button size="sm" disabled={!changed} loading={busy} onClick={() => run(async () => { await api.put(`/super/settings/${row.key}`, { value: v }); onSaved(); }, 'Saved')}>Save</Button>
      </div>
    </div>
  );
}

function ChangePassword({ email }) {
  const [f, setF] = useState({ current_password: '', new_password: '' });
  const [run, busy] = useAction();
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.post('/auth/super/change-password', f); setF({ current_password: '', new_password: '' }); }, 'Password changed'); }}>
      <h3>Your password</h3>
      <input type="hidden" autoComplete="username" value={email} readOnly />
      <Input label="Current password" type="password" autoComplete="current-password" required value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} />
      <Input label="New password" type="password" autoComplete="new-password" required minLength={8} value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} />
      <Button variant="secondary" loading={busy}>Change password</Button>
    </form>
  );
}
