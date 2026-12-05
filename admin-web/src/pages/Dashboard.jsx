import { Link } from 'react-router-dom';
import { useEffect } from 'react';
import { useAlerts, useLoad, Loading, ErrorMsg, useAdmin } from '../core.jsx';
import { inr, fmtTime, fmtDate } from '../format.js';

export default function Dashboard() {
  const { version, enableBrowserNotifications, priceTurn } = useAlerts();
  const { can } = useAdmin();
  const d = useLoad('/dashboard');
  useEffect(() => { if (version) d.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorMsg error={d.error} />;
  const s = d.data.summary;
  const open = d.data.open_by_status;

  return (
    <div>
      <div className="page-head">
        <h1>Today · {fmtDate(d.data.today)}</h1>
        {'Notification' in window && Notification.permission === 'default' && (
          <button className="btn btn-sm btn-ghost" onClick={enableBrowserNotifications}>Enable browser notifications</button>
        )}
      </div>

      <div className="stats">
        <Stat label="Completed sales (net)" value={inr(s.net_sales)} sub={`${s.completed_orders} delivered`} tone="good" />
        <Stat label="Pending orders" value={s.pending_orders} sub={inr(s.pending_value)} />
        <Stat label="Cancelled" value={s.cancelled_orders} sub={inr(s.cancelled_value)} tone="muted" />
        <Stat label="Orders placed today" value={s.total_orders} />
      </div>

      <div className="two-col">
        <section className="card pad">
          <h2>Needs attention</h2>
          <div className="pipeline">
            {[['placed', 'New'], ['accepted', 'Received'], ['preparing', 'Preparing'], ['out_for_delivery', 'Out for delivery']].map(([k, label]) => (
              <Link key={k} to={`/orders?status=${k}`} className={`pipe pipe-${k}`}><strong>{open[k] || 0}</strong><span>{label}</span></Link>
            ))}
          </div>
          {d.data.unacknowledged.length > 0 ? (
            <table className="table">
              <thead><tr><th>Order</th><th>Delivery</th><th>Items</th><th className="num">Total</th></tr></thead>
              <tbody>
                {d.data.unacknowledged.map((o) => (
                  <tr key={o.id}>
                    <td><Link to={`/orders/${o.id}`}>{o.order_number}</Link><br /><small className="muted">{fmtTime(o.created_at)}</small></td>
                    <td>{o.delivery_type === 'asap' ? '⚡ Express' : `${fmtDate(o.delivery_date)} · ${o.slot_label}`}</td>
                    <td>{o.item_count}</td>
                    <td className="num">{inr(o.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="muted">No new orders waiting. 🌼</p>}
          {priceTurn > 0 && <p><Link to="/price-requests">🪔 {priceTurn} pooja price request{priceTurn > 1 ? 's' : ''} waiting for your price →</Link></p>}
          {d.data.open_enquiries > 0 && can('manager') && <p><Link to="/enquiries">📋 {d.data.open_enquiries} event enquiries need a reply →</Link></p>}
        </section>

        <section className="card pad">
          <h2>Today’s deliveries by slot</h2>
          {d.data.today_deliveries.length ? (
            <ul className="bars">
              {d.data.today_deliveries.map((r) => {
                const max = Math.max(...d.data.today_deliveries.map((x) => x.orders));
                return (
                  <li key={r.slot_label}>
                    <span>{r.slot_label}</span>
                    <span className="bar"><i style={{ width: `${(r.orders / max) * 100}%` }} /></span>
                    <b>{r.orders}</b>
                  </li>
                );
              })}
            </ul>
          ) : <p className="muted">No deliveries scheduled today.</p>}

          <h2 className="mt">Low stock today</h2>
          {d.data.low_stock.length ? (
            <ul className="plain">
              {d.data.low_stock.map((p) => (
                <li key={p.product_id}>
                  <span className={`tag tag-${p.department}`}>{p.department === 'fruits' ? 'Fruit' : 'Flower'}</span> {p.name}
                  <strong className={Number(p.remaining) <= 0 ? 'danger' : 'warn'}> {Number(p.remaining) <= 0 ? 'sold out' : `${Number(p.remaining)} ${p.unit} left`}</strong>
                </li>
              ))}
            </ul>
          ) : <p className="muted">All stock looks healthy.</p>}
          <Link to="/inventory" className="btn btn-sm btn-ghost">Update stock →</Link>
        </section>
      </div>
    </div>
  );
}

export function Stat({ label, value, sub, tone }) {
  return (
    <div className={`stat card ${tone ? `stat-${tone}` : ''}`}>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}
