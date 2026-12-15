import { useState } from 'react';
import { Async, DateRange, Stat, DataTable } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { ColumnChart } from '@phoolwala/shared/charts.jsx';
import { money, todayIST, fmtDateTime, km } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

export default function Earnings() {
  const [range, setRange] = useState({ from: todayIST(-6), to: todayIST() });
  const r = useData(() => api.get(`/agent/reports?from=${range.from}&to=${range.to}`), [range.from, range.to]);
  return (
    <div className="stack" style={{ maxWidth: 760, margin: '0 auto' }}>
      <h1 style={{ margin: 0 }}>Earnings &amp; collections</h1>
      <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
      <Async state={r}>
        {({ summary: s, daily, settlement: b, payouts, deposits }) => (
          <>
            <div className="card">
              <div className="card-head"><h3>Collected from customers</h3><span className="muted small">{s.deliveries} deliveries</span></div>
              <div className="stats">
                <Stat label="💵 Cash" value={money(s.cash_collected, { exact: true })} sub={`${s.cash_orders} orders`} />
                <Stat label="📱 UPI" value={money(s.upi_collected, { exact: true })} sub={`${s.upi_orders} orders · city account`} />
                <Stat accent label="Total" value={money(s.collected_total, { exact: true })} sub={`delivery charges ${money(s.delivery_fees, { exact: true })}`} />
              </div>
            </div>
            <div className="stats">
              <Stat accent label="Earned" value={money(s.earnings)} sub={Number(s.earnings) > 0 ? `${s.deliveries} deliveries` : 'salaried rider · paid by the city'} icon="wallet" />
              <Stat label="Distance" value={km(s.distance_km)} sub="shop → customer" />
              <Stat label="Avg. delivery time" value={`${s.avg_delivery_minutes} min`} sub="order to door" />
            </div>
            <div className="card">
              <h3>Deliveries by day</h3>
              <ColumnChart data={daily.map((d) => ({ day: d.day, value: d.delivered }))} format={(v) => `${v}`} label="Deliveries" />
            </div>
            <div className="card">
              <div className="card-head"><h3>Cash & settlement</h3><span className="muted small">all time</span></div>
              <div className="stats">
                <Stat label="Cash in hand" value={money(b?.cash_in_hand)} sub="hand over at the city office" />
                <Stat label="Total earned" value={money(b?.earned_all_time)} />
                <Stat label="Due to you" value={money(b?.balance_due)} sub={`paid so far ${money(b?.paid_all_time)}`} />
              </div>
            </div>
            {deposits.length > 0 && (
              <div className="card"><h3>Cash handed over</h3>
                <DataTable rows={deposits} columns={[{ key: 'created_at', label: 'Date', render: (x) => fmtDateTime(x.created_at) }, { key: 'note', label: 'Note' }, { key: 'amount', label: 'Amount', num: true, render: (x) => money(x.amount, { exact: true }) }]} />
              </div>
            )}
            {payouts.length > 0 && (
              <div className="card"><h3>Payments to you</h3>
                <DataTable rows={payouts} columns={[{ key: 'created_at', label: 'Date', render: (x) => fmtDateTime(x.created_at) }, { key: 'method', label: 'Method', render: (x) => x.method.toUpperCase() }, { key: 'reference', label: 'Reference' }, { key: 'amount', label: 'Amount', num: true, render: (x) => money(x.amount, { exact: true }) }]} />
              </div>
            )}
          </>
        )}
      </Async>
    </div>
  );
}
