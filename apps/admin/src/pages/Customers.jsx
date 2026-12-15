import { useState } from 'react';
import { Async, DataTable, Button, downloadCsv } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { money, fmtDate, fmtDateTime } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

export default function Customers() {
  useTitle('Customers');
  const [q, setQ] = useState('');
  const st = useData(() => api.get(`/admin/customers${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`), [q]);
  const cols = [
    { key: 'name', label: 'Customer', render: (c) => <b>{c.name}</b> },
    { key: 'phone', label: 'Phone' },
    { key: 'orders', label: 'Orders', num: true },
    { key: 'delivered', label: 'Delivered', num: true },
    { key: 'spent', label: 'Spent', num: true, render: (c) => money(c.spent, { exact: true }) },
    { key: 'last_order_at', label: 'Last order', render: (c) => fmtDateTime(c.last_order_at), csv: (c) => fmtDateTime(c.last_order_at) },
    { key: 'created_at', label: 'Joined', render: (c) => fmtDate(c.created_at), csv: (c) => fmtDate(c.created_at) },
  ];
  return (
    <div className="stack">
      <div className="row wrap between">
        <input className="input" style={{ maxWidth: 320 }} placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search customers" />
        <Button variant="secondary" size="sm" disabled={!st.data?.length} onClick={() => downloadCsv('customers.csv', cols, st.data)}>Export CSV</Button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Customers who have ordered in your city.</p>
      <Async state={st}>{(rows) => <DataTable rows={rows} columns={cols} empty="No customers yet" />}</Async>
    </div>
  );
}
