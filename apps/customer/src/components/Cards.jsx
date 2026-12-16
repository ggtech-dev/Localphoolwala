import { Link } from 'react-router-dom';
import { money, km, perUnit } from '@phoolwala/shared/format.js';
import { Stars } from '@phoolwala/shared/ui.jsx';
import { Icon } from '@phoolwala/shared/icons.jsx';

const KIND = { fruits: ['🍎', 'Fruit shop'], pooja: ['🪔', 'Pooja store'], flowers: ['💐', 'Flower shop'] };
const kind = (s) => KIND[s.shop_type] || KIND.flowers;

export function ProductCard({ p }) {
  const available = p.shop_count > 0;
  return (
    <Link to={`/product/${p.id}`} className={`pcard ${available ? '' : 'unavailable'}`}>
      <div className="img">
        {p.image_url ? <img src={p.image_url} alt="" loading="lazy" /> : <div className="center" style={{ fontSize: '3rem', paddingTop: '30%' }}>{p.department === 'fruits' ? '🍎' : p.department === 'pooja' ? '🪔' : '🌸'}</div>}
        {available ? <span className="badge green">{p.shop_count} shop{p.shop_count > 1 ? 's' : ''}</span> : <span className="badge">Not nearby</span>}
      </div>
      <div className="body">
        <div className="name">{p.name}</div>
        {p.name_te && <div className="te-name te">{p.name_te}</div>}
        <div className="price">
          {available ? <>from {money(p.min_price)} <small>{perUnit(p.unit_label, p.unit_grams)}</small></> : <small>Check back soon</small>}
        </div>
      </div>
    </Link>
  );
}

export function ShopCard({ s }) {
  return (
    <Link to={`/shop/${s.id}`} className={`shop-card ${s.accepting ? '' : 'closed'}`}>
      <div className="shop-cover">{s.photo_url ? <img src={s.photo_url} alt="" /> : kind(s)[0]}</div>
      <div className="grow stack" style={{ gap: '.2rem' }}>
        <div className="row between"><b className="ellipsis">{s.shop_name}</b><Stars value={s.rating} count={s.rating_count} /></div>
        <div className="muted small ellipsis">{kind(s)[0]} {kind(s)[1]} · {s.address_line}</div>
        <div className="meta">
          {s.accepting ? <span><Icon name="clock" />{s.eta_minutes} min</span> : <span className="badge red">Closed now</span>}
          <span><Icon name="pin" />{km(s.distance_km)}</span>
          {s.item_count != null && <span><Icon name="flower" />{s.item_count} items</span>}
        </div>
      </div>
    </Link>
  );
}
