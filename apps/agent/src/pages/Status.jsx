import { useSession } from '@phoolwala/shared/shell.jsx';
import { Button, Steps } from '@phoolwala/shared/ui.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { Documents } from './Profile.jsx';
import { useT, tr } from '@phoolwala/shared/i18n.jsx';

export default function Status() {
  const t = useT();
  const { user, refresh, signOut } = useSession();
  const docsDone = ['photo', 'licence', 'id_proof'].every((k) => (k === 'photo' ? user.photo_url : user.documents?.[k]));
  const v = {
    pending: ['⏳', t('Application under review'), t('The city team will verify your documents and call you for a short orientation.')],
    rejected: ['📝', t('Application not approved'), user.status_reason || t('Please contact the city team.')],
    suspended: ['⛔', t('Account suspended'), user.status_reason || t('Please contact the city team.')],
  }[user.status];
  return (
    <div className="stack" style={{ maxWidth: 640, margin: '0 auto' }}>
      <div className="card center stack">
        <div style={{ fontSize: '3.2rem' }}>{v[0]}</div>
        <h1>{v[1]}</h1>
        <p className="muted">{v[2]}</p>
        <p className="small muted">{t('Partner code')} <b>{user.code}</b> · LocalPhoolwala {user.franchise_name}</p>
        <Button variant="secondary" onClick={refresh}><Icon name="refresh" size={16} /> {t('Check status')}</Button>
      </div>
      {user.status === 'pending' && (
        <div className="card">
          <Steps items={[
            { title: t('Application sent'), state: 'done' },
            { title: t('Upload photo, licence and ID'), state: docsDone ? 'done' : 'current' },
            { title: t('Verification by the city team'), state: docsDone ? 'current' : '' },
            { title: t('Go online and start earning') },
          ]} />
        </div>
      )}
      <Documents />
      <Button variant="ghost" onClick={signOut}><Icon name="logout" size={16} /> {t('Sign out')}</Button>
    </div>
  );
}
