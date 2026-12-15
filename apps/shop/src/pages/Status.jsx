import { useSession } from '@phoolwala/shared/shell.jsx';
import { Button, Steps } from '@phoolwala/shared/ui.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { fmtDateTime } from '@phoolwala/shared/format.js';
import { Documents } from './Profile.jsx';

/** Shown until the city team approves the shop */
export default function Status() {
  const { user, refresh, signOut } = useSession();
  const docsDone = ['licence', 'id_proof'].every((k) => user.documents?.[k]);
  const view = {
    pending: { icon: '⏳', title: 'Application under review', text: 'The city team is checking your details. You will be able to take orders as soon as they approve your shop.' },
    rejected: { icon: '📝', title: 'Application not approved', text: user.status_reason || 'Please contact the city team.' },
    suspended: { icon: '⛔', title: 'Shop suspended', text: user.status_reason || 'Please contact the city team.' },
  }[user.status];
  return (
    <div className="stack status-page" style={{ maxWidth: 640, margin: '0 auto' }}>
      <div className="card center stack">
        <div className="big">{view.icon}</div>
        <h1>{view.title}</h1>
        <p className="muted">{view.text}</p>
        <p className="small muted">{user.shop_type === 'fruits' ? '🍎 Fruit shop' : '🌸 Flower shop'} · Shop code <b>{user.code}</b> · LocalPhoolwala {user.franchise_name} · registered {fmtDateTime(user.created_at)}</p>
        <Button variant="secondary" onClick={refresh}><Icon name="refresh" size={16} /> Check status</Button>
      </div>
      {user.status === 'pending' && (
        <div className="card">
          <Steps items={[
            { title: 'Registered', sub: 'Shop details and location received', state: 'done' },
            { title: 'Upload documents', sub: 'Trade licence and owner ID proof', state: docsDone ? 'done' : 'current' },
            { title: 'City team review', sub: 'Usually within one working day', state: docsDone ? 'current' : '' },
            { title: 'Start receiving orders', sub: `Add your ${user.shop_type === 'fruits' ? 'fruits' : 'flowers'} and prices, then switch to Open` },
          ]} />
        </div>
      )}
      <Documents />
      <Button variant="ghost" onClick={signOut}><Icon name="logout" size={16} /> Sign out</Button>
    </div>
  );
}
