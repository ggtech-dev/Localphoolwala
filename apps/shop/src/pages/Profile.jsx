import { useEffect, useState } from 'react';
import { Button, Input, UploadButton, useAction, Badge, Modal, AccountStatus, Select } from '@phoolwala/shared/ui.jsx';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { money , feeRange } from '@phoolwala/shared/format.js';
import { AlertsSetting } from '@phoolwala/shared/alerts.jsx';
import { api } from '../api.js';
import { ShopPin } from '../components/ShopPin.jsx';
import { useT, tr } from '@phoolwala/shared/i18n.jsx';

const DOCS = [
  { key: 'licence', label: 'Trade licence', required: true },
  { key: 'id_proof', label: 'Owner ID proof (Aadhaar / PAN)', required: true },
  { key: 'bank_proof', label: 'Cancelled cheque or passbook', required: false },
];

export function Documents() {
  const { user, setUser } = useSession();
  const [run] = useAction();
  const [busy, setBusy] = useState(null);
  const up = (kind) => async (file) => {
    setBusy(kind);
    try { const s = await run(() => api.upload(`/shop/me/files/${kind}`, file), tr('Uploaded')); setUser({ ...user, ...s }); } catch { /* shown */ } finally { setBusy(null); }
  };
  return (
    <div className="card">
      <h3>{tr('Documents')}</h3>
      <p className="muted small">{tr('Photos or PDF, up to 5 MB. Only you and the city team can see them.')}</p>
      <div className="doc-row">
        <span className="avatar sq">{user.photo_url ? <img src={user.photo_url} alt="" /> : '🏪'}</span>
        <div className="grow"><b>{tr('Shop photo')}</b><div className="small muted">{tr('Shown to customers')}</div></div>
        <UploadButton label={user.photo_url ? tr('Change') : tr('Upload')} accept="image/*" busy={busy === 'photo'} onFile={up('photo')} />
      </div>
      {DOCS.map((d) => (
        <div key={d.key} className="doc-row">
          <Icon name="file" />
          <div className="grow"><b>{tr(d.label)}</b> {d.required && <span className="muted small">({tr('required')})</span>}
            <div className="small">{user.documents?.[d.key] ? <><Badge tone="green">{tr('Uploaded')}</Badge> <button className="link-btn small" onClick={() => api.openFile(user.documents[d.key]).catch(() => {})}>{tr('View')}</button></> : <Badge tone="gold">{tr('Missing')}</Badge>}</div></div>
          <UploadButton label={user.documents?.[d.key] ? tr('Replace') : tr('Upload')} busy={busy === d.key} onFile={up(d.key)} />
        </div>
      ))}
    </div>
  );
}

export default function Profile({ alerts }) {
  const { user, setUser, signOut, refresh } = useSession();
  const [f, setF] = useState(() => ({ ...user, opens_at: user.opens_at?.slice(0, 5), closes_at: user.closes_at?.slice(0, 5) }));
  const [areas, setAreas] = useState([]);
  useEffect(() => { api.get('/shop/areas').then(setAreas).catch(() => {}); }, []);
  const [pw, setPw] = useState(null);
  const [run, busy] = useAction();
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function save(e) {
    e.preventDefault();
    const s = await run(() => api.put('/shop/me', {
      shop_name: f.shop_name, owner_name: f.owner_name, email: f.email || '', address_line: f.address_line, landmark: f.landmark, pincode: f.pincode,
      area_id: Number(f.area_id), opens_at: f.opens_at, closes_at: f.closes_at, prep_minutes: Number(f.prep_minutes),
      gstin: f.gstin, trade_licence_no: f.trade_licence_no, bank_account_name: f.bank_account_name, bank_account_no: f.bank_account_no || '', bank_ifsc: f.bank_ifsc || '', upi_id: f.upi_id,
    }), tr('Shop details saved'));
    setUser({ ...user, ...s });
    refresh();
  }

  return (
    <div className="stack" style={{ maxWidth: 760, margin: '0 auto' }}>
      <div className="card row">
        <span className="avatar lg sq">{user.photo_url ? <img src={user.photo_url} alt="" /> : '🏪'}</span>
        <div className="grow"><h2 style={{ margin: 0 }}>{user.shop_name}</h2><div className="muted small">{{ fruits: `🍎 ${tr('Fruit shop')}`, pooja: `🪔 ${tr('Pooja store')}` }[user.shop_type] || `🌸 ${tr('Flower shop')}`} · {user.code} · LocalPhoolwala {user.franchise_name}</div><AccountStatus status={user.status} /></div>
      </div>
      <div className="card">
        <h3>{tr('Your terms')}</h3>
        <div className="kv">
          <dt>{tr('Platform commission')}</dt><dd>{tr('{pct}% of order value', { pct: Number(user.terms?.commission_pct) })}</dd>
          <dt>{tr('Delivery fee (paid by customer)')}</dt><dd>{feeRange(user.terms?.delivery_fee_slabs, user.terms?.delivery_fee)} {tr('per order')}{user.terms?.delivery_fee_slabs?.length ? ` ${tr('by order size')}` : ''}</dd>
          <dt>{tr('Minimum order')}</dt><dd>{money(user.terms?.min_order_amount)}</dd>
        </div>
        <p className="small muted mt-s">{tr('Set by LocalPhoolwala head office. Delivery is done by our partners, so you only pack the flowers.')}</p>
      </div>

      <form className="card stack" onSubmit={save}>
        <h3>{tr('Shop details')}</h3>
        <div className="form-grid">
          <Input label={tr('Shop name')} value={f.shop_name} onChange={set('shop_name')} required />
          <Input label={tr('Owner name')} value={f.owner_name} onChange={set('owner_name')} required />
        </div>
        <div className="form-grid">
          <Input label={tr('Opens at')} type="time" value={f.opens_at} onChange={set('opens_at')} />
          <Input label={tr('Closes at')} type="time" value={f.closes_at} onChange={set('closes_at')} />
          <Input label={tr('Packing time (minutes)')} type="number" min="1" max="240" value={f.prep_minutes} onChange={set('prep_minutes')} hint={tr('Used for the delivery time customers see')} />
        </div>
        <Select label={tr('Area')} required value={f.area_id ? String(f.area_id) : ''} onChange={set('area_id')}
          hint={tr('Your area is not in the list? Call the city team to add it.')}
          options={[{ value: '', label: tr('Choose area') }, ...areas.map((a) => ({ value: String(a.id), label: a.name_te ? `${a.name} · ${a.name_te}` : a.name }))]} />
        {user.status === 'approved' && <ShopPin />}
        <Input label={tr('Address')} value={f.address_line} onChange={set('address_line')} required />
        <div className="form-grid">
          <Input label={tr('Landmark')} value={f.landmark || ''} onChange={set('landmark')} />
          <Input label={tr('Pincode')} value={f.pincode} onChange={set('pincode')} required />
          <Input label={tr('Email')} type="email" value={f.email || ''} onChange={set('email')} />
        </div>
        <h3 className="mt-s">{tr('Business & bank')}</h3>
        <div className="form-grid">
          <Input label={tr('Trade licence no.')} value={f.trade_licence_no || ''} onChange={set('trade_licence_no')} />
          <Input label={tr('GSTIN')} value={f.gstin || ''} onChange={set('gstin')} />
          <Input label={tr('Account holder')} value={f.bank_account_name || ''} onChange={set('bank_account_name')} />
          <Input label={tr('Account number')} value={f.bank_account_no || ''} onChange={set('bank_account_no')} />
          <Input label={tr('IFSC')} value={f.bank_ifsc || ''} onChange={set('bank_ifsc')} />
          <Input label={tr('UPI ID')} value={f.upi_id || ''} onChange={set('upi_id')} />
        </div>
        <Button loading={busy}>{tr('Save changes')}</Button>
      </form>

      <div className="card"><AlertsSetting alerts={alerts} what={tr('Get a sound and popup for every new order, even when the phone is locked.')} /></div>

      <Documents />

      <div className="row">
        <Button variant="secondary" className="grow" onClick={() => setPw({ current_password: '', new_password: '' })}><Icon name="shield" size={16} /> {tr('Change password')}</Button>
        <Button variant="secondary" className="grow" onClick={signOut}><Icon name="logout" size={16} /> {tr('Sign out')}</Button>
      </div>
      <Modal open={!!pw} title={tr('Change password')} onClose={() => setPw(null)}
        footer={<Button loading={busy} onClick={() => run(() => api.post('/auth/shop/change-password', pw), tr('Password changed')).then(() => setPw(null))}>{tr('Change password')}</Button>}>
        {pw && <div className="stack">
          <Input label={tr('Current password')} type="password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} />
          <Input label={tr('New password')} type="password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} hint={tr('At least 8 characters')} />
        </div>}
      </Modal>
    </div>
  );
}
