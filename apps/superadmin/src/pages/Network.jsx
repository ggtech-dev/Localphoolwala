import { useState } from 'react';
import { Async, DataTable, Select, AccountStatus, Badge, DateRange, Button, downloadCsv } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { money, fmtDate, km, todayIST, VEHICLES } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { CityTabs } from '@phoolwala/shared/console.jsx';

function useFiltered(path, franchises) {
  const [fid, setFid] = useState('');
  const [range, setRange] = useState({ from: todayIST(-29), to: todayIST() });
  const qs = new URLSearchParams({ from: range.from, to: range.to, ...(fid ? { franchise_id: fid } : {}) });
  const st = useData(() => api.get(`${path}?${qs}`), [qs.toString()]);
  const bar = (rows, cols, name) => (
    <div className="row wrap between">
      <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
      <div className="row">
        <CityTabs franchises={franchises} value={fid} onChange={setFid} />
        <Button variant="secondary" size="sm" disabled={!rows?.length} onClick={() => downloadCsv(`${name}_${range.from}_${range.to}.csv`, cols, rows)}>CSV</Button>
      </div>
    </div>
  );
  return { st, bar };
}

export function Shops({ franchises }) {
  useTitle('Shops · all cities');
  const { st, bar } = useFiltered('/super/shops', franchises);
  const cols = [
    { key: 'shop_name', label: 'Shop', render: (s) => <><b>{s.shop_name}</b> <span className="tiny muted">{s.code}</span><div className="tiny muted">{s.owner_name} · {s.phone}</div></> },
    { key: 'franchise_name', label: 'City' },
    { key: 'shop_type', label: 'Sells', render: (s) => ({ fruits: '🍎 Fruits', pooja: '🪔 Pooja' }[s.shop_type] || '🌸 Flowers') },
    { key: 'status', label: 'Status', render: (s) => <AccountStatus status={s.status} /> },
    { key: 'orders', label: 'Orders', num: true }, { key: 'delivered', label: 'Delivered', num: true },
    { key: 'items_total', label: 'Item sales', num: true, render: (s) => money(s.items_total, { exact: true }) },
    { key: 'commission', label: 'Commission', num: true, render: (s) => money(s.commission, { exact: true }) },
    { key: 'rating', label: 'Rating', num: true, render: (s) => (s.rating ? `${s.rating}★` : '–') },
    { key: 'balance_due', label: 'Unpaid', num: true, render: (s) => money(s.balance_due, { exact: true }) },
    { key: 'created_at', label: 'Joined', render: (s) => fmtDate(s.created_at) },
  ];
  return (
    <div className="stack">
      <p className="muted" style={{ margin: 0 }}>City admins approve shops in their own city. This view covers every city.</p>
      {bar(st.data, cols, 'shops')}
      <Async state={st}>{(rows) => <DataTable rowKey="shop_id" rows={rows} columns={cols} empty="No shops yet" />}</Async>
    </div>
  );
}

export function Partners({ franchises }) {
  useTitle('Delivery partners · all cities');
  const { st, bar } = useFiltered('/super/agents', franchises);
  const cols = [
    { key: 'name', label: 'Partner', render: (a) => <><b>{a.name}</b> <span className="tiny muted">{a.code}</span><div className="tiny muted">{a.phone} · {VEHICLES[a.vehicle_type]}</div></> },
    { key: 'franchise_name', label: 'City' },
    { key: 'status', label: 'Status', render: (a) => <AccountStatus status={a.status} /> },
    { key: 'is_online', label: 'Now', render: (a) => <Badge tone={a.is_online ? 'green' : ''}>{a.is_online ? 'Online' : 'Offline'}</Badge> },
    { key: 'deliveries', label: 'Deliveries', num: true },
    { key: 'distance_km', label: 'Distance', num: true, render: (a) => km(a.distance_km) },
    { key: 'earnings', label: 'Earnings', num: true, render: (a) => money(a.earnings, { exact: true }) },
    { key: 'cash_in_hand', label: 'Cash in hand', num: true, render: (a) => money(a.cash_in_hand, { exact: true }) },
    { key: 'balance_due', label: 'Unpaid', num: true, render: (a) => money(a.balance_due, { exact: true }) },
    { key: 'rating', label: 'Rating', num: true, render: (a) => (a.rating ? `${a.rating}★` : '–') },
  ];
  return (
    <div className="stack">
      {bar(st.data, cols, 'partners')}
      <Async state={st}>{(rows) => <DataTable rowKey="agent_id" rows={rows} columns={cols} empty="No delivery partners yet" />}</Async>
    </div>
  );
}
