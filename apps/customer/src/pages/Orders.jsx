import { Link } from 'react-router-dom';
import { Async, Empty, OrderStatus } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useSession } from '@phoolwala/shared/shell.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { money, fmtDateTime, fmtDay } from '@phoolwala/shared/format.js';
import { api } from '../api.js';
import { PriceRequestList } from './PoojaPrice.jsx';
import { SubscriptionList } from './Subscribe.jsx';

export default function Orders() {
  const { user } = useSession();
  const orders = useData(() => (user ? api.get('/customer/orders') : Promise.resolve([])), [user?.id], { pollMs: 15000 });
  if (!user) return <Empty icon="🧾" title="Sign in to see your orders" action={<Link className="btn mt" to="/login?next=/orders">Sign in</Link>} />;
  return (
    <div className="stack">
      <h1>Your orders</h1>
      <SubscriptionList />
      <PriceRequestList />
      <Async state={orders}>
        {(list) => list.length ? (
          <div className="stack">
            {list.map((o) => (
              <Link key={o.id} to={`/orders/${o.id}`} className="card" style={{ color: 'inherit' }}>
                <div className="row between" style={{ flexWrap: 'wrap', rowGap: '.45rem' }}>
                  {/* on a small phone the status drops under the shop name instead of squeezing it */}
                  <div className="row" style={{ flex: '1 1 190px', minWidth: 0 }}><span className="shop-cover" style={{ width: 46, height: 46, fontSize: '1.3rem', borderRadius: 12 }}>{o.group_id ? '🛵' : '💐'}</span>
                    <div><b>{o.shop_name}</b><div className="muted small">{o.source === 'price_request' ? <>🪔 Pooja order · for {fmtDay(o.scheduled_for)}, {o.scheduled_slot}</> : o.group_id ? <>{o.group_size} shops, one delivery · {fmtDateTime(o.placed_at)}</> : fmtDateTime(o.placed_at)}</div></div></div>
                  <OrderStatus status={o.status} />
                </div>
                <hr className="divider" />
                <div className="row between small">
                  <span className="muted ellipsis grow">{o.group_id ? `${o.item_count} items` : o.item_names}</span>
                  <span className="strong">{money(o.total)}</span>
                  <Icon name="chevron" size={16} />
                </div>
              </Link>
            ))}
          </div>
        ) : <Empty icon="🌸" title="No orders yet" action={<Link className="btn mt" to="/">Order fresh flowers</Link>}>Your orders will show up here.</Empty>}
      </Async>
    </div>
  );
}
