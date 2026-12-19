import { useState } from 'react';
import { Button, Modal, ReasonDialog, AccountStatus, Badge, Loading, ErrorBox, DataTable, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { MapView } from '@phoolwala/shared/map.jsx';
import { fmtDateTime, money, VEHICLES, ago } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { usePhotoViewer } from '@phoolwala/shared/viewer.jsx';

export const SHOP_DOCS = [
  { key: 'licence', label: 'Trade licence' },
  { key: 'id_proof', label: 'Owner ID proof' },
  { key: 'bank_proof', label: 'Cancelled cheque / passbook' },
];
export const AGENT_DOCS = [
  { key: 'licence', label: 'Driving licence' },
  { key: 'id_proof', label: 'Aadhaar / ID proof' },
  { key: 'rc', label: 'Vehicle RC' },
];

const ACTIONS = {
  pending: [{ a: 'approve', label: 'Approve', variant: '' }, { a: 'reject', label: 'Reject', variant: 'danger secondary' }],
  approved: [{ a: 'suspend', label: 'Suspend', variant: 'danger secondary' }],
  suspended: [{ a: 'reactivate', label: 'Reactivate', variant: '' }],
  rejected: [{ a: 'approve', label: 'Approve after all', variant: 'secondary' }],
};

/** Shop or partner profile with documents and approve / reject / suspend actions (managers only). */
export function ReviewDialog({ kind, id, onClose, onChanged }) {
  const { user } = useSession();
  const isShop = kind === 'shop';
  const base = isShop ? '/admin/shops' : '/admin/agents';
  const st = useData(() => (id ? api.get(`${base}/${id}`) : Promise.resolve(null)), [id]);
  const [run, busy] = useAction();
  const [ask, setAsk] = useState(null);
  const p = st.data;
  const manager = user.role === 'manager';
  const docs = isShop ? SHOP_DOCS : AGENT_DOCS;
  const [viewer, view] = usePhotoViewer(api);
  const missing = p ? docs.filter((d) => !p.documents?.[d.key]).map((d) => d.label) : [];

  const act = (action, reason) => run(async () => {
    await api.post(`${base}/${id}/review`, { action, reason });
    st.reload(); onChanged?.();
  }, { approve: 'Approved — they can start now', reject: 'Application rejected', suspend: 'Suspended', reactivate: 'Reactivated' }[action]);

  const [removing, setRemoving] = useState(false);
  const isTest = p && /\(test\)/i.test(isShop ? p.shop_name : p.name);
  const remove = (reason) => run(async () => {
    await api.del(`${base}/${id}`, { reason });
    onChanged?.(); onClose();
  }, isShop ? 'Shop removed' : 'Partner removed');

  return (
    <Modal open={Boolean(id)} wide onClose={onClose} title={p ? (isShop ? p.shop_name : p.name) : 'Loading…'}
      footer={p && (manager ? <>
        <Button variant={isTest ? 'danger' : 'danger secondary'} loading={busy} onClick={() => setRemoving(true)}>{isTest ? 'Remove test account' : 'Remove'}</Button>
        <div className="grow" />
        {(ACTIONS[p.status] || []).map((x) => (
          <Button key={x.a} variant={x.variant} loading={busy}
            onClick={() => (['reject', 'suspend'].includes(x.a) ? setAsk(x.a) : act(x.a))}>{x.label}</Button>
        ))}
      </> : <span className="small muted">Only the city manager can approve or suspend.</span>)}>
      {!p && st.loading && <Loading />}
      {!p && st.error && <ErrorBox error={st.error} onRetry={st.reload} />}
      {p && (
        <div className="stack">
          <div className="row wrap">
            <AccountStatus status={p.status} /> <Badge>{p.code}</Badge>
            {isShop && <Badge tone={{ fruits: 'green', pooja: 'violet' }[p.shop_type] || 'gold'}>{{ fruits: '🍎 Fruit shop', pooja: '🪔 Pooja store' }[p.shop_type] || '🌸 Flower shop'}</Badge>}
            {isShop ? <Badge tone={p.is_open ? 'green' : ''}>{p.is_open ? 'Open switch ON' : 'Closed'}</Badge>
              : <Badge tone={p.is_online ? 'green' : ''}>{p.is_online ? 'Online' : 'Offline'}</Badge>}
            <span className="small muted">Applied {fmtDateTime(p.created_at)}</span>
          </div>
          {p.status_reason && <div className="alert warn">Reason on record: {p.status_reason}</div>}
          {p.status === 'pending' && missing.length > 0 && <div className="alert warn">Missing documents: {missing.join(', ')}. Ask them to upload before approving.</div>}

          <div className="grid-2">
            <dl className="kv">
              {isShop ? (
                <>
                  <dt>Owner</dt><dd>{p.owner_name}</dd>
                  <dt>Phone</dt><dd><a href={`tel:${p.phone}`}>{p.phone}</a></dd>
                  {p.email && <><dt>Email</dt><dd>{p.email}</dd></>}
                  <dt>Address</dt><dd>{p.address_line}{p.landmark ? `, ${p.landmark}` : ''} — {p.pincode}</dd>
                  <dt>Hours</dt><dd>{String(p.opens_at).slice(0, 5)} – {String(p.closes_at).slice(0, 5)} · prep {p.prep_minutes} min</dd>
                  <dt>GSTIN</dt><dd>{p.gstin || '–'}</dd>
                  <dt>Trade licence no.</dt><dd>{p.trade_licence_no || '–'}</dd>
                </>
              ) : (
                <>
                  <dt>Phone</dt><dd><a href={`tel:${p.phone}`}>{p.phone}</a></dd>
                  <dt>Vehicle</dt><dd>{VEHICLES[p.vehicle_type]} {p.vehicle_number ? `· ${p.vehicle_number}` : ''}</dd>
                  <dt>Licence no.</dt><dd>{p.driving_licence_no || '–'}</dd>
                  <dt>Aadhaar</dt><dd>{p.aadhaar_last4 ? `XXXX XXXX ${p.aadhaar_last4}` : '–'}</dd>
                  <dt>Last location</dt><dd>{p.location_at ? ago(p.location_at) : 'never shared'}</dd>
                </>
              )}
              <dt>Bank</dt><dd>{p.bank_account_name ? `${p.bank_account_name} · ${p.bank_account_no ? `A/c ••••${String(p.bank_account_no).slice(-4)}` : ''} · ${p.bank_ifsc || ''}` : '–'}</dd>
              <dt>UPI</dt><dd>{p.upi_id || '–'}</dd>
            </dl>
            {p.lat != null ? <MapView markers={[{ id: 'p', kind: isShop ? 'shop' : 'agent', lat: p.lat, lng: p.lng, popup: isShop ? p.shop_name : p.name }]} /> : <div className="card flat muted small">No location yet</div>}
          </div>

          <div>
            <h3>Documents</h3>
            <div className="row wrap">
              {(() => {
                // photo + every uploaded document, so the viewer can step through them with ‹ ›
                const all = [...(p.photo_url ? [{ key: 'photo', url: p.photo_url, label: `${isShop ? p.shop_name : p.name} — photo` }] : []),
                  ...docs.filter((d) => p.documents?.[d.key]).map((d) => ({ key: d.key, url: p.documents[d.key], label: `${isShop ? p.shop_name : p.name} — ${d.label}` }))];
                const at = (k) => all.findIndex((x) => x.key === k);
                return <>
                  {p.photo_url && <button type="button" className="doc-thumb" onClick={() => view(all, at('photo'))}>🖼️ Photo</button>}
                  {docs.map((d) => (p.documents?.[d.key]
                    ? <button key={d.key} type="button" className="doc-thumb" onClick={() => view(all, at(d.key))}>📄 {d.label}</button>
                    : <span key={d.key} className="doc-thumb muted">⛔ {d.label} — missing</span>))}
                </>;
              })()}
            </div>
            {viewer}
          </div>

          {isShop && (
            <div>
              <ShopPhotos shopId={p.id} menu={p.menu || []} onChanged={st.reload} />
              <h3>Menu ({p.menu?.length || 0} {{ fruits: 'fruits', pooja: 'pooja items' }[p.shop_type] || 'flowers'})</h3>
              <DataTable rowKey="name" rows={p.menu || []} empty="No flowers listed yet" columns={[
                { key: 'photo', label: 'Photo', render: (m) => (m.photo_url
                  ? <button type="button" onClick={() => { const ph = (p.menu || []).filter((x) => x.photo_url); view(ph.map((x) => ({ url: x.photo_url, label: `${x.name} — ${money(x.price, { exact: true })} / ${x.unit_label}` })), ph.indexOf(m)); }} className={`menu-photo ${m.photo_warning ? 'warned' : ''}`} title={m.photo_warning ? `Warned: ${m.photo_warning}` : 'See the shop\'s photo'}><img src={m.photo_url} alt={`${m.name} photo`} loading="lazy" /></button>
                  : <span className="tiny muted">none</span>) },
                { key: 'name', label: 'Item' }, { key: 'unit_label', label: 'Unit' },
                { key: 'price', label: 'Price', num: true, render: (m) => money(m.price, { exact: true }) },
                { key: 'stock_qty', label: 'Stock', num: true, render: (m) => m.stock_qty ?? '∞' },
                { key: 'is_available', label: 'Available', render: (m) => (m.is_available ? 'Yes' : 'No') },
              ]} />
            </div>
          )}

          {p.log?.length > 0 && (
            <div>
              <h3>Review history</h3>
              <div className="stack" style={{ gap: '.3rem' }}>
                {p.log.map((l, i) => <div key={i} className="small"><span className="muted">{fmtDateTime(l.created_at)}</span> · <b>{l.action}</b> by {l.by_name || 'system'}{l.details?.reason ? ` — ${l.details.reason}` : ''}</div>)}
              </div>
            </div>
          )}
        </div>
      )}
      <ReasonDialog open={Boolean(ask)} title={ask === 'reject' ? 'Reject application' : 'Suspend account'} confirmText={ask === 'reject' ? 'Reject' : 'Suspend'}
        presets={ask === 'reject' ? ['Documents unclear or missing', 'Outside our service area', 'Duplicate account'] : ['Repeated customer complaints', 'Cash not deposited', 'Documents expired']}
        onClose={() => setAsk(null)} onConfirm={(reason) => act(ask, reason)} />
      <ReasonDialog open={removing} title={`Remove ${p ? (isShop ? p.shop_name : p.name) : ''}?`} confirmText={isShop ? 'Remove shop' : 'Remove partner'}
        label="Why remove it? Only an account with no orders or payments can be removed; otherwise suspend it."
        presets={['Test account — real shops have joined', 'Registered by mistake', 'Duplicate account']}
        onClose={() => setRemoving(false)} onConfirm={remove} />
    </Modal>
  );
}

const PHOTO_PRESETS = ['Flowers look damaged or wilted', 'Photo is blurry or too dark', 'Photo is not of this flower', 'Not your own photo (from the internet)'];

/**
 * The shop's own photos of its flowers, as customers see them next to the shop's price.
 * The city team checks them and can warn the shop: a warned photo is hidden from customers until the shop uploads a new one.
 */
function ShopPhotos({ shopId, menu, onChanged }) {
  const [run] = useAction();
  const [warn, setWarn] = useState(null);
  const [big, setBig] = useState(null);
  const [only, setOnly] = useState('all');
  const withPhoto = menu.filter((m) => m.photo_url);
  const warned = withPhoto.filter((m) => m.photo_warning);
  const list = only === 'warned' ? warned : withPhoto;
  return (
    <div className="stack" style={{ gap: '.6rem' }}>
      <div className="row between wrap">
        <h3 style={{ margin: 0 }}>Item photos ({withPhoto.length} of {menu.length})</h3>
        {warned.length > 0 && (
          <div className="seg-mini">
            <button type="button" className={only === 'all' ? 'on' : ''} onClick={() => setOnly('all')}>All photos</button>
            <button type="button" className={only === 'warned' ? 'on' : ''} onClick={() => setOnly('warned')}>Warned ({warned.length})</button>
          </div>
        )}
      </div>
      <p className="small muted" style={{ margin: 0 }}>Customers see these real photos next to this shop's price. If the flowers look damaged or the photo is wrong, <b>warn the shop</b>: the photo is hidden from customers until the shop uploads a fresh one.</p>
      {withPhoto.length === 0 ? <div className="alert small"><span>📷</span><div>This shop has not added its own photos yet. Customers see the sample catalogue photo.</div></div> : (
        <div className="photo-review-grid">
          {list.map((m) => (
            <div key={m.product_id} className={`photo-review ${m.photo_warning ? 'warned' : ''}`}>
              <button type="button" className="pic" onClick={() => setBig(m)} aria-label={`See ${m.name} photo bigger`}><img src={m.photo_url} alt={`${m.name} photo from the shop`} loading="lazy" /></button>
              <div className="info">
                <b className="ellipsis" title={m.name}>{m.name}</b>
                <span className="tiny muted">{money(m.price, { exact: true })} · added {m.photo_at ? ago(m.photo_at) : '—'}</span>
                {m.photo_warning
                  ? <span className="tiny warn-note">⚠️ {m.photo_warning}{m.photo_warned_by_name ? ` — ${m.photo_warned_by_name}` : ''}</span>
                  : <span className="tiny ok-note">✓ Visible to customers</span>}
              </div>
              {m.photo_warning
                ? <Button size="sm" variant="secondary" onClick={() => run(() => api.del(`/admin/shops/${shopId}/products/${m.product_id}/photo-warning`), 'Warning cleared · photo visible again').then(onChanged).catch(() => {})}>Clear warning</Button>
                : <Button size="sm" variant="danger secondary" onClick={() => setWarn(m)}>⚠️ Warn shop</Button>}
            </div>
          ))}
        </div>
      )}
      <Modal open={!!big} title={big ? big.name : ''} onClose={() => setBig(null)}
        footer={big && !big.photo_warning ? <Button variant="danger secondary" onClick={() => { setWarn(big); setBig(null); }}>⚠️ Warn shop about this photo</Button> : null}>
        {big && <img src={big.photo_url} alt={`${big.name} photo from the shop`} style={{ width: '100%', borderRadius: 12, display: 'block' }} />}
      </Modal>
      <ReasonDialog open={!!warn} title={warn ? `Warn about the ${warn.name} photo` : ''} label="What is wrong with the photo?" confirmText="Warn shop & hide photo"
        presets={PHOTO_PRESETS} onClose={() => setWarn(null)}
        onConfirm={(note) => run(() => api.post(`/admin/shops/${shopId}/products/${warn.product_id}/photo-warning`, { note }), 'Shop warned · photo hidden from customers').then(onChanged)} />
    </div>
  );
}
