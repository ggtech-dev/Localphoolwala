import { useState } from 'react';
import { Async, Badge, Button, DataTable, Input, Modal, Select, Switch, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { fmtDateTime } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

export default function Admins({ franchises }) {
  useTitle('City admins');
  const st = useData(() => api.get('/super/admins'), []);
  const [edit, setEdit] = useState(null);   // admin row or 'new'
  const [reset, setReset] = useState(null); // admin row
  return (
    <div className="stack">
      <div className="row between wrap">
        <p className="muted" style={{ margin: 0 }}>A <b>manager</b> can approve shops and partners and record payouts. <b>Staff</b> can watch orders and help customers.</p>
        <Button disabled={!franchises.length} onClick={() => setEdit('new')}>+ New admin</Button>
      </div>
      <Async state={st}>
        {(rows) => (
          <DataTable rows={rows} onRowClick={(a) => setEdit(a)} empty="No city admins yet" columns={[
            { key: 'name', label: 'Name', render: (a) => <b>{a.name}</b> },
            { key: 'email', label: 'Email' },
            { key: 'franchise_name', label: 'City' },
            { key: 'role', label: 'Role', render: (a) => <Badge tone={a.role === 'manager' ? 'brand' : ''}>{a.role}</Badge> },
            { key: 'is_active', label: 'Status', render: (a) => <Badge tone={a.is_active ? 'green' : 'red'}>{a.is_active ? 'Active' : 'Deactivated'}</Badge> },
            { key: 'last_login_at', label: 'Last sign-in', render: (a) => (a.last_login_at ? fmtDateTime(a.last_login_at) : 'never') },
            { key: 'act', label: '', noSort: true, render: (a) => <Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); setReset(a); }}>Reset password</Button> },
          ]} />
        )}
      </Async>
      {edit && <AdminForm admin={edit === 'new' ? null : edit} franchises={franchises} onClose={() => setEdit(null)} onSaved={st.reload} />}
      {reset && <ResetForm admin={reset} onClose={() => setReset(null)} />}
    </div>
  );
}

function AdminForm({ admin, franchises, onClose, onSaved }) {
  const [f, setF] = useState(admin
    ? { name: admin.name, phone: admin.phone || '', role: admin.role, is_active: admin.is_active }
    : { franchise_id: franchises[0]?.id || '', email: '', name: '', phone: '', role: 'manager', password: '' });
  const [run, busy] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = () => run(async () => {
    if (admin) await api.put(`/super/admins/${admin.id}`, f);
    else await api.post('/super/admins', { ...f, franchise_id: Number(f.franchise_id) });
    onSaved(); onClose();
  }, admin ? 'Admin updated' : 'Admin created — share the email and password with them');
  return (
    <Modal open title={admin ? `${admin.name} · ${admin.franchise_name}` : 'New city admin'} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Back</Button><Button loading={busy} onClick={save}>{admin ? 'Save' : 'Create admin'}</Button></>}>
      <div className="stack">
        {!admin && <Select label="City" value={f.franchise_id} onChange={set('franchise_id')} options={franchises.map((x) => ({ value: x.id, label: `${x.name} (${x.code})` }))} />}
        {!admin && <Input label="Work email" type="email" required value={f.email} onChange={set('email')} />}
        <Input label="Full name" required value={f.name} onChange={set('name')} />
        <Input label="Phone" inputMode="numeric" maxLength={10} value={f.phone} onChange={set('phone')} />
        <Select label="Role" value={f.role} onChange={set('role')} options={[{ value: 'manager', label: 'Manager — approvals and payouts' }, { value: 'staff', label: 'Staff — orders and support' }]} />
        {!admin && <Input label="First password" type="text" autoComplete="new-password" required hint="At least 8 characters with a letter and a number. They can change it later." value={f.password} onChange={set('password')} />}
        {admin && <Switch checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} label={f.is_active ? 'Active — can sign in' : 'Deactivated — cannot sign in'} />}
      </div>
    </Modal>
  );
}

function ResetForm({ admin, onClose }) {
  const [pw, setPw] = useState('');
  const [run, busy] = useAction();
  return (
    <Modal open title={`New password for ${admin.name}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Back</Button><Button loading={busy} disabled={pw.length < 8} onClick={() => run(async () => { await api.post(`/super/admins/${admin.id}/reset-password`, { password: pw }); onClose(); }, 'Password reset')}>Set password</Button></>}>
      <Input label="New password" type="text" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} hint="Share it with the admin privately." />
    </Modal>
  );
}
