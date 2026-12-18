import { useState } from 'react';
import { Button, useAction } from '@phoolwala/shared/ui.jsx';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { getPosition } from '@phoolwala/shared/hooks.js';
import { tr } from '@phoolwala/shared/i18n.jsx';
import { api } from '../api.js';

/** "I am at my shop — save exact location": the phone's GPS becomes the shop position riders navigate to. No map. */
export function ShopPin({ compact = false }) {
  const { user, setUser } = useSession();
  const [run, busy] = useAction();
  const [locating, setLocating] = useState(false);
  const saved = !!user.pin_at;
  if (compact && saved) return null;
  async function save() {
    setLocating(true);
    try {
      const p = await run(() => getPosition({ timeout: 20000 }));
      const s = await run(() => api.post('/shop/me/pin', { lat: p.lat, lng: p.lng, accuracy: p.accuracy ?? 0 }), tr('Exact shop location saved — riders will come straight to your shop'));
      setUser({ ...user, ...s });
    } catch { /* toast already shown */ } finally { setLocating(false); }
  }
  return (
    <div className={`alert ${saved ? 'success' : 'warn'} small`}>
      <span>{saved ? '✅' : '📍'}</span>
      <div className="grow stack" style={{ gap: '.4rem' }}>
        <div>
          {saved
            ? <><b>{tr('Exact shop location saved.')}</b> {tr('Riders navigate straight to your shop.')}</>
            : <><b>{tr('Help riders find your shop:')}</b> {tr('stand inside or at the door of your shop with this phone, turn on location (GPS), and tap the button once.')}</>}
        </div>
        <Button size="sm" variant={saved ? 'secondary' : undefined} loading={busy || locating} onClick={save}>
          📍 {saved ? tr('Save again (I am at my shop)') : tr('I am at my shop — save exact location')}
        </Button>
      </div>
    </div>
  );
}
