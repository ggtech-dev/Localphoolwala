import { useState } from 'react';
import { Button, Input, Select, UploadButton, useAction, Badge, Modal, Avatar, AccountStatus, Stars } from '@phoolwala/shared/ui.jsx';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { money, VEHICLES } from '@phoolwala/shared/format.js';
import { AlertsSetting } from '@phoolwala/shared/alerts.jsx';
import { api } from '../api.js';
import { useT, tr } from '@phoolwala/shared/i18n.jsx';

const DOCS = [
  { key: 'licence', label: 'Driving licence' }, // translated where shown
  { key: 'id_proof', label: 'Aadhaar / ID proof' },
  { key: 'rc', label: 'Vehicle RC' },
];

export function Documents() {
  const { user, setUser } = useSession();
  const [run] = useAction();
  const [busy, setBusy] = useState(null);
  const up = (kind) => async (file) => {
    setBusy(kind);
    try { const a = await run(() => api.upload(`/agent/me/files/${kind}`, file), tr('Uploaded')); setUser({ ...user, ...a }); } catch { /* shown */ } finally { setBusy(null); }
  };
  return (
    <div className="card">
      <h3>{tr('Documents')}</h3>
      <div className="doc-row" style={{ display: 'flex', gap: '.8rem', alignItems: 'center', padding: '.7rem 0', borderBottom: '1px dashed var(--line)' }}>
        <Avatar name={user.name} src={user.photo_url} />
        <div className="grow"><b>{tr('Your photo')}</b><div className="small muted">{tr('Customers see it when you deliver')}</div></div>
        <UploadButton label={user.photo_url ? tr('Change') : tr('Upload')} accept="image/*" busy={busy === 'photo'} onFile={up('photo')} />
      </div>
      {DOCS.map((d) => (
        <div key={d.key} style={{ display: 'flex', gap: '.8rem', alignItems: 'center', padding: '.7rem 0', borderBottom: '1px dashed var(--line)' }}>
          <Icon name="file" />
          <div className="grow"><b>{tr(d.label)}</b><div className="small">{user.documents?.[d.key] ? <><Badge tone="green">{tr('Uploaded')}</Badge> <button className="link-btn small" onClick={() => api.openFile(user.documents[d.key]).catch(() => {})}>{tr('View')}</button></> : <Badge tone="gold">{tr('Missing')}</Badge>}</div></div>
          <UploadButton label={user.documents?.[d.key] ? tr('Replace') : tr('Upload')} busy={busy === d.key} onFile={up(d.key)} />
        </div>
      ))}
    </div>
  );
}

export default function Profile({ online, alerts }) {
  const { user, setUser, signOut } = useSession();
  const [f, setF] = useState(user);
  const [pw, setPw] = useState(null);
  const [run, busy] = useAction();
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <div className="stack" style={{ maxWidth: 720, margin: '0 auto' }}>
      <div className="card row">
        <Avatar name={user.name} src={user.photo_url} size="lg" />
        <div className="grow">
          <h2 style={{ margin: 0 }}>{user.name}</h2>
          <div className="muted small">{user.code} · {tr(VEHICLES[user.vehicle_type] || '')} {user.vehicle_number}</div>
          <div className="row mt-s"><AccountStatus status={user.status} /><Stars value={user.rating_count ? user.rating_sum / user.rating_count : null} count={user.rating_count} /></div>
        </div>
      </div>
      <div className="card">
        <div className="kv"><dt>{tr('Pay per delivery')}</dt><dd>{money(user.terms?.agent_payout)}</dd><dt>{tr('City')}</dt><dd>LocalPhoolwala {user.franchise_name}</dd></div>
      </div>
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); run(() => api.put('/agent/me', { name: f.name, vehicle_type: f.vehicle_type, vehicle_number: f.vehicle_number, driving_licence_no: f.driving_licence_no, bank_account_name: f.bank_account_name, bank_account_no: f.bank_account_no || '', bank_ifsc: f.bank_ifsc || '', upi_id: f.upi_id }), tr('Saved')).then((a) => setUser({ ...user, ...a })); }}>
        <h3>{tr('Details')}</h3>
        <div className="form-grid">
          <Input label={tr('Name')} value={f.name} onChange={set('name')} />
          <Select label={tr('Vehicle')} value={f.vehicle_type} onChange={set('vehicle_type')} options={Object.entries(VEHICLES).map(([value, label]) => ({ value, label: tr(label) }))} />
          <Input label={tr('Vehicle number')} value={f.vehicle_number || ''} onChange={set('vehicle_number')} />
          <Input label={tr('Driving licence no.')} value={f.driving_licence_no || ''} onChange={set('driving_licence_no')} />
          <Input label={tr('Account holder')} value={f.bank_account_name || ''} onChange={set('bank_account_name')} />
          <Input label={tr('Account number')} value={f.bank_account_no || ''} onChange={set('bank_account_no')} />
          <Input label={tr('IFSC')} value={f.bank_ifsc || ''} onChange={set('bank_ifsc')} />
          <Input label={tr('UPI ID')} value={f.upi_id || ''} onChange={set('upi_id')} />
        </div>
        <Button loading={busy}>{tr('Save')}</Button>
      </form>
      <div className="card"><AlertsSetting alerts={alerts} what={tr('Get a sound and popup for every new delivery request, even when the phone is locked.')} /></div>
      <Documents />
      <div className="row">
        <Button variant="secondary" className="grow" onClick={() => setPw({ current_password: '', new_password: '' })}><Icon name="shield" size={16} /> {tr('Change password')}</Button>
        <Button variant="secondary" className="grow" disabled={online} title={online ? tr('Go offline first') : ''} onClick={signOut}><Icon name="logout" size={16} /> {tr('Sign out')}</Button>
      </div>
      <Modal open={!!pw} title={tr('Change password')} onClose={() => setPw(null)}
        footer={<Button loading={busy} onClick={() => run(() => api.post('/auth/agent/change-password', pw), tr('Password changed')).then(() => setPw(null))}>{tr('Change password')}</Button>}>
        {pw && <div className="stack">
          <Input label={tr('Current password')} type="password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} />
          <Input label={tr('New password')} type="password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} />
        </div>}
      </Modal>
    </div>
  );
}
