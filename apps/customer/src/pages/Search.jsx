import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Async, Empty, PageHead } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { Icon } from '@phoolwala/shared/icons.jsx';
import { api } from '../api.js';
import { useStore, locQuery } from '../store.jsx';
import { ProductCard } from '../components/Cards.jsx';

// Telugu / local names people type → catalogue words
const ALIASES = { gulabi: 'rose', gulab: 'rose', guláb: 'rose', banti: 'marigold', malle: 'jasmine', mallelu: 'jasmine', chamanthi: 'chrysanthemum', tamara: 'lotus', mala: 'garland', dandalu: 'garland', poolu: 'flower',
  arati: 'banana', aratipandu: 'banana', mamidi: 'mango', danimma: 'pomegranate', jama: 'guava', sapota: 'sapota', seethaphal: 'custard', seetaphal: 'custard', kobbari: 'coconut', pandlu: 'fruit', pandu: 'fruit', khajur: 'dates', anjeer: 'fig' };

export default function Search() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const q = params.get('q') || '';
  const [text, setText] = useState(q);
  const { location } = useStore();
  const catalog = useData(() => api.get(`/public/catalog?${locQuery(location)}`), [location?.lat, location?.lng]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).map((w) => ALIASES[w] || w);

  return (
    <div className="stack">
      <PageHead title="Search" back={() => nav(-1)} />
      <form className="search" onSubmit={(e) => { e.preventDefault(); setParams({ q: text.trim() }); }}>
        <Icon name="search" />
        <input className="input" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Rose, malle, garland, mango, banana…" aria-label="Search" />
      </form>
      <Async state={catalog}>
        {(c) => {
          const catNames = Object.fromEntries(c.categories.map((x) => [x.id, `${x.name} ${x.name_te || ''}`]));
          const hits = c.products.filter((p) => {
            const hay = `${p.name} ${p.name_te || ''} ${p.slug} ${(p.category_ids || []).map((id) => catNames[id]).join(' ')}`.toLowerCase();
            return words.every((w) => hay.includes(w));
          });
          if (!q) return <Empty icon="🔎" title="What are you looking for?">Try “rose”, “jasmine”, “garland”, “mango” or “banana”.</Empty>;
          if (!hits.length) return <Empty icon="🥀" title={`Nothing found for “${q}”`}>Try a simpler word like “rose” or “garland”.</Empty>;
          return <><p className="muted small">{hits.length} result{hits.length > 1 ? 's' : ''} for “{q}”</p><div className="product-grid">{hits.map((p) => <ProductCard key={p.id} p={p} />)}</div></>;
        }}
      </Async>
    </div>
  );
}
