import { useState } from 'react';
import { download } from '../api.js';
import { useLoad, Loading, ErrorMsg, useAdmin } from '../core.jsx';
import { inr, fmtDate, STATUS_TEXT } from '../format.js';
import { Stat } from './Dashboard.jsx';

const PRESETS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['last7', 'Last 7 days'], ['month', 'This month'], ['custom', 'Date range']];

function Bars({ rows, label, value, format = (v) => v }) {
  const max = Math.max(...rows.map((r) => Number(value(r))), 1);
  return (
    <ul className="bars">
      {rows.map((r, i) => (
        <li key={i}>
          <span title={label(r)}>{label(r)}</span>
          <span className="bar"><i style={{ width: `${(Number(value(r)) / max) * 100}%` }} /></span>
          <b>{format(value(r))}</b>
        </li>
      ))}
    </ul>
  );
}

export default function ReportsPage() {
  const { notify } = useAdmin();
  const [preset, setPreset] = useState('today');
  const [range, setRange] = useState({ from: '', to: '' });
  const qs = preset === 'custom' ? (range.from && range.to ? `from=${range.from}&to=${range.to}` : null) : `preset=${preset}`;
  const r = useLoad(qs ? `/reports?${qs}` : null);

  const d = r.data;
  const s = d?.summary;
  const dept = (code) => d?.departments.find((x) => x.department === code) || { orders: 0, sales: 0, quantity: 0 };

  return (
    <div>
      <div className="page-head">
        <h1>Reports</h1>
        {d && <button className="btn btn-ghost" onClick={() => download(`/reports/orders.csv?from=${d.from}&to=${d.to}`, `orders-${d.from}-to-${d.to}.csv`).catch((e) => notify(e.message, 'error'))}>⬇ Export orders CSV</button>}
      </div>
      <div className="toolbar">
        {PRESETS.map(([k, l]) => <button key={k} className={`chip ${preset === k ? 'on' : ''}`} onClick={() => setPreset(k)}>{l}</button>)}
        {preset === 'custom' && <>
          <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} aria-label="From" />
          <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} aria-label="To" />
        </>}
      </div>
      {!qs ? <p className="muted">Choose a start and end date.</p> : r.loading && !d ? <Loading /> : r.error ? <ErrorMsg error={r.error} /> : d && (
        <>
          <p className="small muted">{fmtDate(d.from)}{d.from !== d.to ? ` – ${fmtDate(d.to)}` : ''} · {d.definitions.date_basis}. Completed = delivered. Cancelled and rejected orders are never included in sales.</p>
          <div className="stats">
            <Stat label="Net sales (completed)" value={inr(s.net_sales)} sub="Delivered totals incl. delivery − refunds on them" tone="good" />
            <Stat label="Gross item sales" value={inr(s.gross_sales)} sub="Items in completed orders, before delivery" />
            <Stat label="Completed orders" value={s.completed_orders} sub={`Avg ${inr(s.avg_order_value)}`} />
            <Stat label="Delivery charges" value={inr(s.delivery_charges)} />
            <Stat label="Pending orders" value={s.pending_orders} sub={inr(s.pending_value)} />
            <Stat label="Cancelled / rejected" value={s.cancelled_orders} sub={`${inr(s.cancelled_value)} not counted`} tone="muted" />
            <Stat label="Refunds paid" value={inr(s.refunds)} sub="All money given back, incl. cancelled orders" tone="muted" />
            <Stat label="All orders placed" value={s.total_orders} />
          </div>

          <section className="card pad">
            <h2>Flowers vs Fruits (completed sales)</h2>
            <div className="dept-compare">
              <div className="dc dc-flowers"><span>🌸 Flowers</span><strong>{inr(dept('flowers').sales)}</strong><small>{dept('flowers').orders} orders</small></div>
              <div className="dc dc-fruits"><span>🍎 Fruits</span><strong>{inr(dept('fruits').sales)}</strong><small>{dept('fruits').orders} orders</small></div>
            </div>
          </section>

          <div className="two-col">
            <section className="card pad">
              <h2>Best-selling products</h2>
              {d.top_products.length ? <Bars rows={d.top_products} label={(x) => `${x.department === 'fruits' ? '🍎' : '🌸'} ${x.product_name}`} value={(x) => x.sales} format={inr} /> : <p className="muted">No completed sales yet.</p>}
            </section>
            <section className="card pad">
              <h2>Best-selling categories</h2>
              {d.top_categories.length ? <Bars rows={d.top_categories} label={(x) => x.category} value={(x) => x.sales} format={inr} /> : <p className="muted">No completed sales yet.</p>}
            </section>
            <section className="card pad">
              <h2>Busy delivery times</h2>
              {d.busy_slots.length ? <Bars rows={d.busy_slots} label={(x) => (x.delivery_type === 'asap' ? 'Express' : x.slot)} value={(x) => x.orders} /> : <p className="muted">No orders.</p>}
            </section>
            <section className="card pad">
              <h2>Payment methods (completed)</h2>
              <table className="table">
                <thead><tr><th>Method</th><th>Orders</th><th>Marked paid</th><th className="num">Amount</th></tr></thead>
                <tbody>
                  {d.payment_methods.map((p) => <tr key={p.payment_method}><td>{p.payment_method === 'cod' ? 'Cash on delivery' : p.payment_method.toUpperCase()}</td><td>{p.orders}</td><td>{p.paid_orders}</td><td className="num">{inr(p.amount)}</td></tr>)}
                  {!d.payment_methods.length && <tr><td colSpan={4} className="muted">—</td></tr>}
                </tbody>
              </table>
              <h3 className="mt">Orders by status</h3>
              <table className="table">
                <tbody>{d.by_status.map((b) => <tr key={b.status}><td>{STATUS_TEXT[b.status]}</td><td>{b.orders}</td><td className="num">{inr(b.amount)}</td></tr>)}</tbody>
              </table>
              {d.refunds.length > 0 && <p className="small">{d.refunds.map((x) => `${x.payment_status === 'refunded' ? 'Refunded' : 'Refund pending'}: ${x.orders} (${inr(x.amount)})`).join(' · ')}</p>}
            </section>
          </div>

          {d.daily.length > 1 && (
            <section className="card pad">
              <h2>Day by day</h2>
              <div className="table-wrap"><table className="table">
                <thead><tr><th>Date</th><th>Completed</th><th className="num">Sales</th><th>Cancelled</th></tr></thead>
                <tbody>{d.daily.map((x) => <tr key={x.day}><td>{fmtDate(x.day)}</td><td>{x.completed}</td><td className="num">{inr(x.sales)}</td><td>{x.cancelled}</td></tr>)}</tbody>
              </table></div>
            </section>
          )}

          <section className="card pad">
            <h2>Low stock today</h2>
            {d.low_stock.length ? (
              <ul className="plain">{d.low_stock.map((p) => <li key={p.product_id}><span className={`tag tag-${p.department}`}>{p.department === 'fruits' ? 'Fruit' : 'Flower'}</span> {p.name} — <strong className="warn">{Number(p.remaining)} {p.unit} left</strong></li>)}</ul>
            ) : <p className="muted">Nothing is running low.</p>}
          </section>
        </>
      )}
    </div>
  );
}
