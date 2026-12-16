import { useState } from 'react';
import { Async, DateRange, Stat, DataTable, Empty } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { ColumnChart } from '@phoolwala/shared/charts.jsx';
import { money, todayIST, fmtDateTime, fmtNum } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { useT, tr } from '@phoolwala/shared/i18n.jsx';

export default function Reports() {
  const [range, setRange] = useState({ from: todayIST(-6), to: todayIST() });
  const r = useData(() => api.get(`/shop/reports?from=${range.from}&to=${range.to}`), [range.from, range.to]);
  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>{tr('Earnings')}</h1>
      <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
      <Async state={r}>
        {({ summary: s, daily, top_products, settlement, payouts }) => (
          <>
            <div className="stats">
              <Stat accent label={tr('You earned')} value={money(s.shop_earnings)} sub={tr('{n} delivered orders', { n: s.delivered })} icon="wallet" />
              <Stat label={tr('Order value')} value={money(s.items_total)} sub={tr('flowers sold (delivered)')} />
              <Stat label={tr('Platform commission')} value={money(s.commission)} sub={tr('already deducted')} />
              <Stat label={tr('Orders')} value={fmtNum(s.orders)} sub={tr('{n} cancelled / rejected · {pct}% completed', { n: s.cancelled + s.rejected, pct: s.completion_rate_pct })} />
            </div>
            <div className="card">
              <div className="card-head"><h3>{tr('Your earnings by day')}</h3></div>
              <ColumnChart data={daily.map((d) => ({ day: d.day, value: d.shop_earnings }))} format={(v) => money(v)} label={tr('Earned')} color="var(--series-3)" />
            </div>
            <div className="card">
              <div className="card-head"><h3>{tr('Settlement')}</h3><span className="muted small">{tr('all time')}</span></div>
              <div className="stats">
                <Stat label={tr('Total earned')} value={money(settlement?.earned_all_time)} />
                <Stat label={tr('Paid to you')} value={money(settlement?.paid_all_time)} />
                <Stat label={tr('Due to you')} value={money(settlement?.balance_due)} sub={tr('paid by your city office')} />
              </div>
              {payouts.length > 0 && (
                <div className="mt">
                  <DataTable rows={payouts} columns={[
                    { key: 'created_at', label: tr('Date'), render: (p) => fmtDateTime(p.created_at) },
                    { key: 'method', label: tr('Method'), render: (p) => p.method.toUpperCase() },
                    { key: 'reference', label: tr('Reference') },
                    { key: 'amount', label: tr('Amount'), num: true, render: (p) => money(p.amount, { exact: true }) },
                  ]} />
                </div>
              )}
            </div>
            <div className="card">
              <h3>{tr('Best sellers')}</h3>
              {top_products.length ? (
                <DataTable rowKey="product_id" rows={top_products} columns={[
                  { key: 'name', label: tr('Item') },
                  { key: 'quantity', label: tr('Qty'), num: true },
                  { key: 'orders', label: tr('Orders'), num: true },
                  { key: 'sales', label: tr('Sales'), num: true, render: (p) => money(p.sales) },
                ]} />
              ) : <Empty icon="📈" title={tr('No sales in this period')} />}
            </div>
            <div className="card">
              <h3>{tr('Day by day')}</h3>
              <DataTable rowKey="day" rows={[...daily].reverse()} columns={[
                { key: 'day', label: tr('Day') },
                { key: 'orders', label: tr('Orders'), num: true },
                { key: 'delivered', label: tr('Delivered'), num: true },
                { key: 'cancelled', label: tr('Cancelled'), num: true },
                { key: 'commission', label: tr('Commission'), num: true, render: (d) => money(d.commission, { exact: true }) },
                { key: 'shop_earnings', label: tr('You earned'), num: true, render: (d) => money(d.shop_earnings, { exact: true }) },
              ]} />
            </div>
          </>
        )}
      </Async>
    </div>
  );
}
