import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Async, Stat, DataTable, DateRange, Badge } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { ColumnChart, MoneySplit } from '@phoolwala/shared/charts.jsx';
import { money, todayIST } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

export default function Dashboard() {
  useTitle('All cities');
  const [range, setRange] = useState({ from: todayIST(-29), to: todayIST() });
  const st = useData(() => api.get(`/super/dashboard?from=${range.from}&to=${range.to}`), [range.from, range.to], { pollMs: 30000 });
  return (
    <Async state={st}>
      {({ today: t, range: r, daily, franchises, counts: c }) => (
        <div className="stack" style={{ gap: '1.25rem' }}>
          <div className="stats">
            <Stat accent label="Sales today" value={money(t.gross_sales)} sub={`${t.delivered} delivered of ${t.orders} · ${c.orders_open} live now`} icon="rupee" />
            <Stat label="Head office earning today" value={money(t.hq_earnings, { exact: true })} sub={`franchises ${money(t.franchise_earnings, { exact: true })}`} icon="wallet" />
            <Stat label="Network" value={`${c.franchises_active} cities`} sub={`${c.shops_approved} shops · ${c.agents_approved} partners (${c.agents_online} online)`} icon="building" />
            <Stat label="Customers" value={c.customers} sub={`${c.shops_pending} shop applications waiting`} icon="users" />
          </div>

          <div className="row wrap between">
            <h2 style={{ margin: 0 }}>Period</h2>
            <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
          </div>

          <div className="two-col">
            <div className="card">
              <div className="card-head"><h3>Delivered sales by day</h3><span className="small muted">{money(r.gross_sales, { exact: true })} · {r.delivered} orders</span></div>
              <ColumnChart data={daily.map((d) => ({ day: d.day, value: d.gross_sales }))} format={(v) => money(v)} label="Sales" />
            </div>
            <div className="card stack">
              <div className="card-head"><h3>Where the money went</h3></div>
              <MoneySplit parts={[
                { label: 'Shops', value: r.shop_earnings }, { label: 'Delivery partners', value: r.agent_earnings },
                { label: 'Franchises', value: r.franchise_earnings }, { label: 'Head office', value: r.hq_earnings },
              ]} />
              <div className="kv small">
                <dt>Commission</dt><dd>{money(r.commission, { exact: true })}</dd>
                <dt>Delivery fees</dt><dd>{money(r.delivery_fees, { exact: true })}</dd>
                <dt>Platform income</dt><dd>{money(r.platform_income, { exact: true })}</dd>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h3>Cities</h3><Link className="small strong" to="/franchises">Manage cities & fees</Link></div>
            <DataTable rowKey="franchise_id" rows={franchises} columns={[
              { key: 'name', label: 'City', render: (f) => <><b>{f.name}</b> <span className="tiny muted">{f.code}</span></> },
              { key: 'status', label: 'Status', render: (f) => <Badge tone={f.status === 'active' ? 'green' : 'gold'}>{f.status}</Badge> },
              { key: 'delivery_fee', label: 'Delivery fee', num: true, render: (f) => money(f.delivery_fee) },
              { key: 'shops_approved', label: 'Shops', num: true, render: (f) => <>{f.shops_approved}{f.shops_pending ? <span className="tiny muted"> +{f.shops_pending} new</span> : null}</> },
              { key: 'agents_approved', label: 'Partners', num: true, render: (f) => `${f.agents_approved} (${f.agents_online} on)` },
              { key: 'orders', label: 'Orders', num: true }, { key: 'delivered', label: 'Delivered', num: true },
              { key: 'gross_sales', label: 'Sales', num: true, render: (f) => money(f.gross_sales, { exact: true }) },
              { key: 'franchise_earnings', label: 'Franchise', num: true, render: (f) => money(f.franchise_earnings, { exact: true }) },
              { key: 'hq_earnings', label: 'Head office', num: true, render: (f) => money(f.hq_earnings, { exact: true }) },
            ]} />
          </div>
        </div>
      )}
    </Async>
  );
}
