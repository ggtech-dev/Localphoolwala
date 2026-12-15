import { useState } from 'react';
import { Async, DataTable, Segmented, AccountStatus, Avatar, Badge } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { money, fmtDate, ago, VEHICLES } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { ReviewDialog } from '../components/Review.jsx';
import { STATUS_TABS } from './Shops.jsx';

export default function Partners({ onChange }) {
  useTitle('Delivery partners');
  const [status, setStatus] = useState('all');
  const [open, setOpen] = useState(null);
  const st = useData(() => api.get(`/admin/agents?status=${status}`), [status], { pollMs: 20000 });
  return (
    <div className="stack">
      <div className="row wrap between">
        <Segmented value={status} onChange={setStatus} options={STATUS_TABS} />
        <span className="small muted">Deliveries and earnings are for the last 30 days</span>
      </div>
      <Async state={st}>
        {(rows) => (
          <DataTable rows={rows} onRowClick={(a) => setOpen(a.id)} empty="No delivery partners here" columns={[
            { key: 'name', label: 'Partner', render: (a) => <div className="row"><Avatar name={a.name} src={a.photo_url} /><div><b>{a.name}</b><div className="tiny muted">{a.code} · {VEHICLES[a.vehicle_type]} {a.vehicle_number || ''}</div></div></div> },
            { key: 'phone', label: 'Phone' },
            { key: 'status', label: 'Status', render: (a) => <AccountStatus status={a.status} /> },
            { key: 'is_online', label: 'Now', render: (a) => (a.status !== 'approved' ? '–' : a.busy ? <Badge tone="violet">On delivery</Badge> : a.is_online ? <Badge tone="green">Online · {ago(a.location_at)}</Badge> : <Badge>Offline</Badge>) },
            { key: 'deliveries_30d', label: 'Deliveries', num: true },
            { key: 'earnings_30d', label: 'Earned', num: true, render: (a) => money(a.earnings_30d) },
            { key: 'rating', label: 'Rating', num: true, render: (a) => (a.rating ? `${a.rating}★` : '–') },
            { key: 'cash_in_hand', label: 'Cash in hand', num: true, render: (a) => <span className={Number(a.cash_in_hand) > 2000 ? 'strong' : ''} style={Number(a.cash_in_hand) > 2000 ? { color: 'var(--red-700)' } : undefined}>{money(a.cash_in_hand, { exact: true })}</span> },
            { key: 'balance_due', label: 'To pay', num: true, render: (a) => money(a.balance_due, { exact: true }) },
            { key: 'created_at', label: 'Joined', render: (a) => fmtDate(a.created_at) },
          ]} />
        )}
      </Async>
      <ReviewDialog kind="agent" id={open} onClose={() => setOpen(null)} onChanged={() => { st.reload(); onChange?.(); }} />
    </div>
  );
}
