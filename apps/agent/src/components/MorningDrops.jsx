import { Badge, Button, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { directionsUrl } from '@phoolwala/shared/map.jsx';
import { subQty } from '@phoolwala/shared/subscriptions.jsx';
import { api } from '../api.js';
import { useT, tr } from '@phoolwala/shared/i18n.jsx';

/**
 * Morning route for daily-flower subscriptions: already paid for, no cash to collect.
 * Pick each pack up at its shop and tap "Delivered" at the door.
 */
export default function MorningDrops() {
  const [run, busy] = useAction();
  const st = useData(() => api.get('/agent/subscription-drops'), [], { pollMs: 30000 });
  const drops = st.data?.drops || [];
  if (!drops.length) return null;
  const left = drops.filter((d) => ['planned', 'packed'].includes(d.status));
  return (
    <div className="card stack" style={{ gap: '.5rem' }}>
      <div className="row between"><h3 style={{ margin: 0 }}>🌼 {tr('Morning subscription drops')}</h3><Badge tone={left.length ? 'gold' : 'green'}>{left.length ? tr('{n} to deliver', { n: left.length }) : tr('All done')}</Badge></div>
      <p className="small muted" style={{ margin: 0 }}>{tr('Already paid — nothing to collect. Pick up at the shop, deliver before the time.')}</p>
      {drops.map((d) => (
        <div key={d.id} className="card flat stack" style={{ gap: '.3rem' }}>
          <div className="row between"><b>{d.time_slot} · {d.customer_name}</b>
            <Badge tone={d.status === 'delivered' ? 'green' : d.status === 'packed' ? 'gold' : d.status === 'missed' ? 'red' : 'blue'}>{d.status === 'planned' ? tr('Not packed yet') : tr(d.status)}</Badge></div>
          <div className="small">📦 {d.shop_name} · <span className="muted">{d.shop_address}</span></div>
          <div className="small">🏠 {d.address.line1}{d.address.landmark ? `, ${d.address.landmark}` : ''}{d.address.area ? `, ${d.address.area}` : ''}{d.address.pin_exact === false ? ` · 📍 ${tr('area only — call')}` : ''} · <a href={`tel:${d.customer_phone}`}>📞 {d.customer_phone}</a></div>
          <div className="small muted">{d.items.map((i) => `${i.name} ${subQty(i.quantity, i)}`).join(', ')}</div>
          {['planned', 'packed'].includes(d.status) && (
            <div className="row wrap">
              <a className="btn sm secondary" href={directionsUrl(d.drop_lat, d.drop_lng)} target="_blank" rel="noreferrer">{tr('Directions')}</a>
              <Button size="sm" loading={busy} onClick={() => run(() => api.post(`/agent/subscription-drops/${d.id}/delivered`).then(st.reload), tr('Delivered') + ' 🌼')}>✓ {tr('Delivered')}</Button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
