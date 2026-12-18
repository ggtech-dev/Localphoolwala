import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Async, Stat, DataTable, OrderStatus, DispatchStatus, Empty } from '@phoolwala/shared/ui.jsx';
import { useTitle, useSession } from '@phoolwala/shared/shell.jsx';
import { MapView } from '@phoolwala/shared/map.jsx';
import { ColumnChart } from '@phoolwala/shared/charts.jsx';
import { money, fmtTime, ago } from '@phoolwala/shared/format.js';
import { OrderDrawer } from './Orders.jsx';

export default function Dashboard({ dash }) {
  const { user } = useSession();
  useTitle(`${user.franchise_name} — today`);
  const [open, setOpen] = useState(null);
  return (
    <Async state={dash}>
      {({ today: t, week, counts: c, map, active_orders }) => (
        <>
          <div className="grid-3">
            <Link to="/orders" className={`alert-tile ${c.orders_no_partner ? 'danger' : c.orders_need_partner ? 'hot' : ''}`}><span className="n">{c.orders_need_partner}</span><div><b>Need a delivery partner</b><div className="small muted">{c.orders_no_partner} with nobody free</div></div></Link>
            <Link to="/orders" className={`alert-tile ${c.orders_waiting_shop ? 'hot' : ''}`}><span className="n">{c.orders_waiting_shop}</span><div><b>Waiting for shop</b><div className="small muted">auto-cancel after the time limit</div></div></Link>
            <Link to="/shops" className={`alert-tile ${c.shops_pending ? 'hot' : ''}`}><span className="n">{c.shops_pending}</span><div><b>Shops to approve</b><div className="small muted">{c.shops_approved} approved · {c.shops_open} open now</div></div></Link>
            <Link to="/price-requests" className={`alert-tile ${c.price_requests_waiting ? 'hot' : ''}`}><span className="n">{c.price_requests_waiting}</span><div><b>🪔 Pooja price requests</b><div className="small muted">call shops, send the customer a price</div></div></Link>
            <Link to="/subscriptions" className={`alert-tile ${c.subscriptions_waiting ? 'hot' : ''}`}><span className="n">{c.subscriptions_waiting}</span><div><b>🌼 Daily flower plans to handle</b><div className="small muted">{c.subscriptions_active} active · {c.subscription_drops_left} packs still to deliver today</div></div></Link>
            <Link to="/partners" className={`alert-tile ${c.agents_pending ? 'hot' : ''}`}><span className="n">{c.agents_pending}</span><div><b>Partners to approve</b><div className="small muted">{c.agents_approved} approved · {c.agents_online} online</div></div></Link>
            {c.item_requests_waiting > 0 && <Link to="/item-requests" className="alert-tile hot"><span className="n">{c.item_requests_waiting}</span><div><b>✅ Shop items to check</b><div className="small muted">new shop items, prices and photos · already live, hide if wrong</div></div></Link>}
          </div>

          <div className="stats">
            <Stat accent label="Sales today" value={money(t.gross_sales)} sub={`${t.delivered} delivered of ${t.orders} orders`} icon="rupee" />
            <Stat label="Franchise earning today" value={money(t.franchise_earnings, { exact: true })} sub={`platform income ${money(t.platform_income, { exact: true })}`} icon="wallet" />
            <Stat label="Live orders" value={c.orders_open} sub={`${t.cancelled + t.rejected} cancelled / rejected today`} icon="receipt" />
            <Stat label="Avg. delivery time" value={`${t.avg_delivery_minutes} min`} sub={`${t.completion_rate_pct}% completed`} icon="clock" />
          </div>

          <div className="two-col">
            <div className="card">
              <div className="card-head"><h3>Live map</h3><span className="small muted">🌸 open shop · 🛵 blue free / yellow busy · 🏠 drop</span></div>
              <MapView className="tall" markers={[
                ...map.shops.map((s) => ({ id: `s${s.id}`, kind: s.accepting ? 'shop' : 'closed', lat: s.lat, lng: s.lng, popup: `<b>${s.shop_name}</b><br/>${s.accepting ? 'Open' : 'Closed'}` })),
                ...map.agents.map((a) => ({ id: `a${a.id}`, kind: a.busy ? 'busy' : 'agent', lat: a.lat, lng: a.lng, popup: `<b>${a.name}</b><br/>${a.busy ? 'On a delivery' : 'Free'} · ${ago(a.location_at)}` })),
              ]} />
            </div>
            <div className="card">
              <div className="card-head"><h3>Last 7 days</h3><span className="small muted">delivered sales</span></div>
              <ColumnChart data={week.map((d) => ({ day: d.day, value: d.gross_sales }))} format={(v) => money(v)} label="Sales" />
              <div className="kv mt">
                <dt>Orders (7 days)</dt><dd>{week.reduce((s, d) => s + d.orders, 0)}</dd>
                <dt>Delivered</dt><dd>{week.reduce((s, d) => s + d.delivered, 0)}</dd>
                <dt>Franchise earning</dt><dd>{money(week.reduce((s, d) => s + Number(d.franchise_earnings), 0), { exact: true })}</dd>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h3>Live orders</h3><Link to="/orders" className="small strong">All orders</Link></div>
            {active_orders.length ? (
              <DataTable rows={active_orders} onRowClick={(o) => setOpen(o.id)} columns={[
                { key: 'order_no', label: 'Order', render: (o) => <b>{o.order_no}{o.source === 'price_request' ? ' 🪔' : ''}</b> },
                { key: 'placed_at', label: 'Placed', render: (o) => fmtTime(o.placed_at) },
                { key: 'shop_name', label: 'Shop' },
                { key: 'customer_name', label: 'Customer' },
                { key: 'status', label: 'Status', render: (o) => <OrderStatus status={o.status} /> },
                { key: 'dispatch_status', label: 'Partner', render: (o) => o.agent_name || <DispatchStatus status={o.dispatch_status} /> },
                { key: 'total', label: 'Total', num: true, render: (o) => money(o.total) },
              ]} />
            ) : <Empty icon="🌙" title="No live orders right now" />}
          </div>
          <OrderDrawer id={open} onClose={() => { setOpen(null); dash.reload(); }} />
        </>
      )}
    </Async>
  );
}
