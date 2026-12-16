import { useSearchParams } from 'react-router-dom';
import { Async, Empty, Segmented } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { api } from '../api.js';
import { useStore, locQuery } from '../store.jsx';
import { ShopCard } from '../components/Cards.jsx';

// Shops near the customer as a plain list (no map: the owner asked for the list straight away).
// ?type=flowers | fruits | pooja shows one kind of shop.
export default function Shops() {
  const { location } = useStore();
  const [params, setParams] = useSearchParams();
  const type = ['flowers', 'fruits', 'pooja'].includes(params.get('type')) ? params.get('type') : '';
  const shops = useData(() => api.get(`/public/shops?${locQuery(location)}${type ? `&type=${type}` : ''}`), [location?.lat, location?.lng, type]);
  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>{type === 'fruits' ? 'Fruit shops near you' : type === 'flowers' ? 'Flower shops near you' : type === 'pooja' ? 'Pooja stores near you' : 'Shops near you'}</h1>
      <Segmented value={type} onChange={(v) => setParams(v ? { type: v } : {}, { replace: true })}
        options={[{ value: '', label: 'All shops' }, { value: 'flowers', label: '🌸 Flowers' }, { value: 'fruits', label: '🍎 Fruits' }, { value: 'pooja', label: '🪔 Pooja' }]} />
      <Async state={shops}>
        {(s) => {
          if (!s.franchise) return <Empty icon="📍" title="We are not in this area yet">Change the delivery location at the top.</Empty>;
          if (!s.shops.length) return <Empty icon={type === 'fruits' ? '🍎' : type === 'pooja' ? '🪔' : '🏪'} title={type === 'fruits' ? 'No fruit shops near you yet' : type === 'pooja' ? 'No pooja stores near you yet' : 'No shops near you yet'} />;
          const open = s.shops.filter((x) => x.accepting).length;
          return (
            <>
              <p className="muted small" style={{ marginTop: '-.4rem' }}>{open} open now · {s.shops.length} within {Number(s.franchise.shop_radius_km)} km</p>
              <div className="grid-2">{s.shops.map((x) => <ShopCard key={x.id} s={x} />)}</div>
            </>
          );
        }}
      </Async>
    </div>
  );
}
