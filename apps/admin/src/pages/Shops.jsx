import { useState } from 'react';
import { Async, DataTable, Segmented, AccountStatus, Avatar, Badge } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { money, fmtDate } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { ReviewDialog } from '../components/Review.jsx';

export const STATUS_TABS = [
  { value: 'pending', label: 'To review' }, { value: 'approved', label: 'Approved' },
  { value: 'suspended', label: 'Suspended' }, { value: 'rejected', label: 'Rejected' }, { value: 'all', label: 'All' },
];

export default function Shops({ onChange }) {
  useTitle('Shops');
  const [status, setStatus] = useState('all');
  const [type, setType] = useState('');
  const [open, setOpen] = useState(null);
  const st = useData(() => api.get(`/admin/shops?status=${status}`), [status], { pollMs: 30000 });
  return (
    <div className="stack">
      <div className="row wrap between">
        <div className="row wrap">
          <Segmented value={status} onChange={setStatus} options={STATUS_TABS} />
          <Segmented value={type} onChange={setType} options={[{ value: '', label: 'All' }, { value: 'flowers', label: '🌸 Flower shops' }, { value: 'fruits', label: '🍎 Fruit shops' }, { value: 'pooja', label: '🪔 Pooja stores' }]} />
        </div>
        <span className="small muted">Sales and orders are for the last 30 days</span>
      </div>
      <Async state={st}>
        {(all) => {
          const rows = type ? all.filter((s) => s.shop_type === type) : all;
          return (
          <DataTable rows={rows} onRowClick={(s) => setOpen(s.id)} empty="No shops here" columns={[
            { key: 'shop_name', label: 'Shop', render: (s) => <div className="row"><Avatar name={s.shop_name} src={s.photo_url} square /><div><b>{s.shop_name}</b><div className="tiny muted">{s.code} · {s.owner_name}</div></div></div> },
            { key: 'shop_type', label: 'Sells', render: (s) => ({ fruits: '🍎 Fruits', pooja: '🪔 Pooja' }[s.shop_type] || '🌸 Flowers') },
            { key: 'phone', label: 'Phone' },
            { key: 'status', label: 'Status', render: (s) => <AccountStatus status={s.status} /> },
            { key: 'accepting', label: 'Now', render: (s) => (s.status === 'approved' ? <Badge tone={s.accepting ? 'green' : ''}>{s.accepting ? 'Taking orders' : 'Closed'}</Badge> : '–') },
            { key: 'menu_items', label: 'Menu', num: true },
            { key: 'orders_30d', label: 'Orders', num: true },
            { key: 'sales_30d', label: 'Item sales', num: true, render: (s) => money(s.sales_30d) },
            { key: 'rating', label: 'Rating', num: true, render: (s) => (s.rating ? `${s.rating}★` : '–') },
            { key: 'balance_due', label: 'To pay', num: true, render: (s) => money(s.balance_due, { exact: true }) },
            { key: 'created_at', label: 'Joined', render: (s) => fmtDate(s.created_at) },
          ]} />
          );
        }}
      </Async>
      <ReviewDialog kind="shop" id={open} onClose={() => setOpen(null)} onChanged={() => { st.reload(); onChange?.(); }} />
    </div>
  );
}
