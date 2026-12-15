import { useState } from 'react';
import { Async, DateRange, Stat, DataTable, Empty } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { ColumnChart } from '@phoolwala/shared/charts.jsx';
import { money, todayIST, fmtDateTime, fmtNum } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

export default function Reports() {
  const [range, setRange] = useState({ from: todayIST(-6), to: todayIST() });
  const r = useData(() => api.get(`/shop/reports?from=${range.from}&to=${range.to}`), [range.from, range.to]);
  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Earnings</h1>
      <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
      <Async state={r}>
        {({ summary: s, daily, top_products, settlement, payouts }) => (
          <>
            <div className="stats">
              <Stat accent label="You earned" value={money(s.shop_earnings)} sub={`${s.delivered} delivered orders`} icon="wallet" />
              <Stat label="Order value" value={money(s.items_total)} sub="flowers sold (delivered)" />
              <Stat label="Platform commission" value={money(s.commission)} sub="already deducted" />
              <Stat label="Orders" value={fmtNum(s.orders)} sub={`${s.cancelled + s.rejected} cancelled / rejected · ${s.completion_rate_pct}% completed`} />
            </div>
            <div className="card">
              <div className="card-head"><h3>Your earnings by day</h3></div>
              <ColumnChart data={daily.map((d) => ({ day: d.day, value: d.shop_earnings }))} format={(v) => money(v)} label="Earned" color="var(--series-3)" />
            </div>
            <div className="card">
              <div className="card-head"><h3>Settlement</h3><span className="muted small">all time</span></div>
              <div className="stats">
                <Stat label="Total earned" value={money(settlement?.earned_all_time)} />
                <Stat label="Paid to you" value={money(settlement?.paid_all_time)} />
                <Stat label="Due to you" value={money(settlement?.balance_due)} sub="paid by your city office" />
              </div>
              {payouts.length > 0 && (
                <div className="mt">
                  <DataTable rows={payouts} columns={[
                    { key: 'created_at', label: 'Date', render: (p) => fmtDateTime(p.created_at) },
                    { key: 'method', label: 'Method', render: (p) => p.method.toUpperCase() },
                    { key: 'reference', label: 'Reference' },
                    { key: 'amount', label: 'Amount', num: true, render: (p) => money(p.amount, { exact: true }) },
                  ]} />
                </div>
              )}
            </div>
            <div className="card">
              <h3>Best sellers</h3>
              {top_products.length ? (
                <DataTable rowKey="product_id" rows={top_products} columns={[
                  { key: 'name', label: 'Item' },
                  { key: 'quantity', label: 'Qty', num: true },
                  { key: 'orders', label: 'Orders', num: true },
                  { key: 'sales', label: 'Sales', num: true, render: (p) => money(p.sales) },
                ]} />
              ) : <Empty icon="📈" title="No sales in this period" />}
            </div>
            <div className="card">
              <h3>Day by day</h3>
              <DataTable rowKey="day" rows={[...daily].reverse()} columns={[
                { key: 'day', label: 'Day' },
                { key: 'orders', label: 'Orders', num: true },
                { key: 'delivered', label: 'Delivered', num: true },
                { key: 'cancelled', label: 'Cancelled', num: true },
                { key: 'commission', label: 'Commission', num: true, render: (d) => money(d.commission, { exact: true }) },
                { key: 'shop_earnings', label: 'You earned', num: true, render: (d) => money(d.shop_earnings, { exact: true }) },
              ]} />
            </div>
          </>
        )}
      </Async>
    </div>
  );
}
