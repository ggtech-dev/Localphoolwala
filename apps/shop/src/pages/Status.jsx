import { useSession } from '@phoolwala/shared/shell.jsx';
import { Button, Steps } from '@phoolwala/shared/ui.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { fmtDateTime } from '@phoolwala/shared/format.js';
import { Documents } from './Profile.jsx';
import { useT, tr } from '@phoolwala/shared/i18n.jsx';

/** Shown until the city team approves the shop */
export default function Status() {
  const { user, refresh, signOut } = useSession();
  const docsDone = ['licence', 'id_proof'].every((k) => user.documents?.[k]);
  const view = {
    pending: { icon: '⏳', title: tr('Application under review'), text: tr('The city team is checking your details. You will be able to take orders as soon as they approve your shop.') },
    rejected: { icon: '📝', title: tr('Application not approved'), text: user.status_reason || tr('Please contact the city team.') },
    suspended: { icon: '⛔', title: tr('Shop suspended'), text: user.status_reason || tr('Please contact the city team.') },
  }[user.status];
  return (
    <div className="stack status-page" style={{ maxWidth: 640, margin: '0 auto' }}>
      <div className="card center stack">
        <div className="big">{view.icon}</div>
        <h1>{view.title}</h1>
        <p className="muted">{view.text}</p>
        <p className="small muted">{{ fruits: `🍎 ${tr('Fruit shop')}`, pooja: `🪔 ${tr('Pooja store')}` }[user.shop_type] || `🌸 ${tr('Flower shop')}`} · {tr('Shop code')} <b>{user.code}</b> · LocalPhoolwala {user.franchise_name} · {tr('registered {when}', { when: fmtDateTime(user.created_at) })}</p>
        <Button variant="secondary" onClick={refresh}><Icon name="refresh" size={16} /> {tr('Check status')}</Button>
      </div>
      {user.status === 'pending' && (
        <div className="card">
          <Steps items={[
            { title: tr('Registered'), sub: tr('Shop details and location received'), state: 'done' },
            { title: tr('Upload documents'), sub: tr('Trade licence and owner ID proof'), state: docsDone ? 'done' : 'current' },
            { title: tr('City team review'), sub: tr('Usually within one working day'), state: docsDone ? 'current' : '' },
            { title: tr('Start receiving orders'), sub: { fruits: tr('Add your fruits and prices, then switch to Open'), pooja: tr('Add your pooja items and prices, then switch to Open') }[user.shop_type] || tr('Add your flowers and prices, then switch to Open') },
          ]} />
        </div>
      )}
      <Documents />
      <Button variant="ghost" onClick={signOut}><Icon name="logout" size={16} /> {tr('Sign out')}</Button>
    </div>
  );
}
