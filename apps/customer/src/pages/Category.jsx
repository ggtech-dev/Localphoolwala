import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Async, Empty, PageHead } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { api } from '../api.js';
import { useStore, locQuery } from '../store.jsx';
import { ProductCard } from '../components/Cards.jsx';
import { PoojaCards } from './PoojaPrice.jsx';
import { SubscribeAd } from './Subscribe.jsx';

// 'Big pooja? Get your price' cards: ready-made pooja lists, or the customer's own list for functions and weddings
const POOJA_HEADING = { en: '🪔 Big pooja? Get your price', te: '🪔 పెద్ద పూజా? మీ ధర తెలుసుకోండి' };
const EVENT_HEADING = { en: '🎊 Big pooja or function? Get your price', te: '🎊 పెద్ద పూజా, శుభకార్యమా? మీ ధర తెలుసుకోండి' };

export default function Category() {
  const { slug } = useParams();
  const nav = useNavigate();
  const { location, setDept } = useStore();
  const catalog = useData(() => api.get(`/public/catalog?${locQuery(location)}`), [location?.lat, location?.lng]);
  const dept = catalog.data?.categories.find((x) => x.slug === slug)?.department;
  useEffect(() => { if (dept) setDept(dept); }, [dept, setDept]);
  return (
    <Async state={catalog}>
      {(c) => {
        const cat = c.categories.find((x) => x.slug === slug);
        if (!cat) return <Empty title="Category not found" />;
        const products = c.products.filter((p) => p.category_ids?.includes(cat.id));
        return (
          <div className="stack">
            <PageHead title={cat.name} back={() => nav(-1)} />
            {cat.name_te && <p className="te muted" style={{ marginTop: '-.8rem' }}>{cat.name_te}</p>}
            {cat.description && <p className="muted">{cat.description}</p>}
            {cat.department === 'fruits' && <p className="small"><Link to="/fruits">🍎 All fruits</Link> · <Link to="/shops?type=fruits">🏪 Fruit shops near you</Link></p>}
            {cat.department === 'pooja' && <p className="small"><Link to="/pooja">🪔 All pooja items</Link> · <Link to="/pooja?tab=stores">🏪 Pooja stores near you</Link></p>}
            {slug === 'daily-pooja' && <div className="lp lp-inline"><SubscribeAd compact /></div>}
            {slug === 'god-seasonal-flowers' && <PoojaCards categorySlug={slug} withCustom heading={POOJA_HEADING} />}
            {/* Events & bulk: every ready pooja list (Ayyappa, Satyanarayana, Gruhapravesam…) plus "make your own list" */}
            {['functions', 'weddings'].includes(slug) && <PoojaCards withCustom heading={EVENT_HEADING} />}
            <div className="product-grid">{products.map((p) => <ProductCard key={p.id} p={p} />)}</div>
          </div>
        );
      }}
    </Async>
  );
}
