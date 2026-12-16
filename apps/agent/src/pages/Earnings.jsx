import { useState } from 'react';
import { Async, DateRange, Stat, DataTable } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { ColumnChart } from '@phoolwala/shared/charts.jsx';
import { money, todayIST, fmtDateTime, km } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { useT, tr } from '@phoolwala/shared/i18n.jsx';

export default function Earnings() {
  const t = useT();
  const [range, setRange] = useState({ from: todayIST(-6), to: todayIST() });
  const r = useData(() => api.get(`/agent/reports?from=${range.from}&to=${range.to}`), [range.from, range.to]);
  return (
    <div className="stack" style={{ maxWidth: 760, margin: '0 auto' }}>
      <h1 style={{ margin: 0 }}>{t('Earnings & collections')}</h1>
      <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
      <Async state={r}>
        {({ summary: s, daily, settlement: b, payouts, deposits }) => (
          <>
            <div className="card">
              <div className="card-head"><h3>{t('Collected from customers')}</h3><span className="muted small">{t('{n} deliveries', { n: s.deliveries })}</span></div>
              <div className="stats">
                <Stat label={`💵 ${t('Cash')}`} value={money(s.cash_collected, { exact: true })} sub={t('{n} orders', { n: s.cash_orders })} />
                <Stat label="📱 UPI" value={money(s.upi_collected, { exact: true })} sub={t('{n} orders · city account', { n: s.upi_orders })} />
                <Stat accent label={t('Total')} value={money(s.collected_total, { exact: true })} sub={t('delivery charges {amount}', { amount: money(s.delivery_fees, { exact: true }) })} />
              </div>
            </div>
            <div className="stats">
              <Stat accent label={t('Earned')} value={money(s.earnings)} sub={Number(s.earnings) > 0 ? t('{n} deliveries', { n: s.deliveries }) : t('salaried rider · paid by the city')} icon="wallet" />
              <Stat label={t('Distance')} value={km(s.distance_km)} sub={t('shop → customer')} />
              <Stat label={t('Avg. delivery time')} value={t('{n} min', { n: s.avg_delivery_minutes })} sub={t('order to door')} />
            </div>
            <div className="card">
              <h3>{t('Deliveries by day')}</h3>
              <ColumnChart data={daily.map((d) => ({ day: d.day, value: d.delivered }))} format={(v) => `${v}`} label={t('Deliveries')} />
            </div>
            <div className="card">
              <div className="card-head"><h3>{t('Cash & settlement')}</h3><span className="muted small">{t('all time')}</span></div>
              <div className="stats">
                <Stat label={t('Cash in hand')} value={money(b?.cash_in_hand)} sub={t('hand over at the city office')} />
                <Stat label={t('Total earned')} value={money(b?.earned_all_time)} />
                <Stat label={t('Due to you')} value={money(b?.balance_due)} sub={t('paid so far {amount}', { amount: money(b?.paid_all_time) })} />
              </div>
            </div>
            {deposits.length > 0 && (
              <div className="card"><h3>{t('Cash handed over')}</h3>
                <DataTable rows={deposits} columns={[{ key: 'created_at', label: t('Date'), render: (x) => fmtDateTime(x.created_at) }, { key: 'note', label: t('Note') }, { key: 'amount', label: t('Amount'), num: true, render: (x) => money(x.amount, { exact: true }) }]} />
              </div>
            )}
            {payouts.length > 0 && (
              <div className="card"><h3>{t('Payments to you')}</h3>
                <DataTable rows={payouts} columns={[{ key: 'created_at', label: t('Date'), render: (x) => fmtDateTime(x.created_at) }, { key: 'method', label: t('Method'), render: (x) => x.method.toUpperCase() }, { key: 'reference', label: t('Reference') }, { key: 'amount', label: t('Amount'), num: true, render: (x) => money(x.amount, { exact: true }) }]} />
              </div>
            )}
          </>
        )}
      </Async>
    </div>
  );
}
