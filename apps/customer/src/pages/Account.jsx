import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Async, Avatar, Button, Empty, Modal, Badge, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { AddressForm } from '../components/AddressForm.jsx';
import Login from './Login.jsx';

export default function Account() {
  const { user, signOut } = useSession();
  const store = useStore();
  const [edit, setEdit] = useState(null);
  const [run] = useAction();
  const addrs = useData(() => (user ? api.get('/customer/addresses') : Promise.resolve([])), [user?.id]);
  const cfg = useData(() => api.get('/public/config'), []);
  if (!user) return <Login />;

  return (
    <div className="stack" style={{ maxWidth: 720, margin: '0 auto' }}>
      <div className="card row">
        <Avatar name={user.name} size="lg" />
        <div className="grow"><h2 style={{ margin: 0 }}>{user.name}</h2><div className="muted">+91 {user.phone}</div></div>
        <Button variant="secondary" size="sm" onClick={() => { signOut(); store.clearCart(); }}><Icon name="logout" size={16} /> Sign out</Button>
      </div>

      <div className="grid-2">
        <Link to="/orders" className="card row" style={{ color: 'inherit' }}><Icon name="receipt" /><b className="grow">Your orders</b><Icon name="chevron" size={16} /></Link>
        <Link to="/subscribe" className="card row" style={{ color: 'inherit' }}><span aria-hidden="true" style={{ fontSize: '1.3rem' }}>🌼</span><div className="grow"><b>Daily pooja flowers</b><div className="muted small">Monthly plan · flowers every morning</div></div><Icon name="chevron" size={16} /></Link>
        <a href={`tel:${(cfg.data?.support_phone || '').replace(/\s/g, '')}`} className="card row" style={{ color: 'inherit' }}><Icon name="phone" /><div className="grow"><b>Help & support</b><div className="muted small">{cfg.data?.support_phone}</div></div></a>
      </div>

      <div className="section-title"><h2>Saved addresses</h2><Button size="sm" variant="soft" onClick={() => setEdit({})}><Icon name="plus" size={16} /> Add</Button></div>
      <Async state={addrs}>
        {(list) => list.length ? (
          <div className="card pad-0">
            {list.map((a) => (
              <div key={a.id} className="list-item">
                <Icon name="pin" />
                <div className="grow">
                  <b>{a.label}</b> {a.is_default && <Badge tone="green">Default</Badge>} {!a.serviceable_city && <Badge tone="red">Outside delivery area</Badge>}
                  <div className="small">{a.line1}{a.landmark ? `, ${a.landmark}` : ''}, {a.city} {a.pincode}</div>
                  <div className="muted small">{a.contact_name} · {a.contact_phone}</div>
                </div>
                <button className="btn icon sm ghost" aria-label="Edit" onClick={() => setEdit(a)}><Icon name="edit" size={16} /></button>
                <button className="btn icon sm ghost" aria-label="Delete" style={{ color: 'var(--red-700)' }}
                  onClick={() => window.confirm('Delete this address?') && run(() => api.del(`/customer/addresses/${a.id}`), 'Address deleted').then(addrs.reload)}><Icon name="x" size={16} /></button>
              </div>
            ))}
          </div>
        ) : <div className="card"><Empty icon="🏠" title="No saved addresses">Add your home so checkout is one tap.</Empty></div>}
      </Async>

      <Modal open={!!edit} title={edit?.id ? 'Edit address' : 'New address'} onClose={() => setEdit(null)}>
        {edit && <AddressForm initial={edit.id ? edit : null} start={store.location} onCancel={() => setEdit(null)} onSaved={() => { setEdit(null); addrs.reload(); }} />}
      </Modal>
    </div>
  );
}
