import { Link } from 'react-router-dom';
import { useApp } from '../store.jsx';
import { useFetch, ProductGrid, Spinner, Steps, ProductCard, useReorder } from '../components.jsx';
import { inr, fmtDate, STATUS_TEXT } from '../format.js';

export default function Home() {
  const { t, nameOf, fruitsEnabled, customer, config } = useApp();
  const cats = useFetch('/categories?department=flowers');
  const featured = useFetch('/products?department=flowers&featured=1&limit=8');
  const collections = useFetch('/collections');
  const purposes = (cats.data || []).filter((c) => c.is_purpose);

  return (
    <div className="page">
      <section className="hero">
        <div className="container">
          <h1>{config?.store?.tagline || 'Fresh flowers for every occasion'}</h1>
          <p className="hero-sub">Choose what you need flowers for — we will show the right sets, bouquets and delivery times.</p>
        </div>
      </section>

      <div className="container">
        <section className="section">
          <h2 className="section-title">{t('what_for')}</h2>
          {cats.loading ? <Spinner /> : (
            <div className="purpose-grid">
              {purposes.map((c) => (
                <Link key={c.id} to={`/flowers/${c.slug}`} className="purpose-tile">
                  <span className="purpose-icon" aria-hidden="true">{c.icon}</span>
                  <span className="purpose-name">{nameOf(c)}</span>
                </Link>
              ))}
              <Link to="/flowers/bouquets?gift=1" className="purpose-tile purpose-gift">
                <span className="purpose-icon" aria-hidden="true">🎁</span>
                <span className="purpose-name">{t('send_gift')}</span>
              </Link>
            </div>
          )}
        </section>

        <section className="how card pad">
          <h2 className="h3">{t('how_it_works')}</h2>
          <Steps current={1} />
        </section>

        {customer && <ReorderStrip />}

        {fruitsEnabled && (
          <Link to="/fruits" className="banner banner-fruits">
            <span className="banner-emoji" aria-hidden="true">🍎🍌🥭</span>
            <span>
              <strong>{t('fruits_now')}</strong>
              <span>{t('fruits_now_sub')}</span>
            </span>
            <span className="banner-cta">Shop fruits →</span>
          </Link>
        )}

        {(collections.data || []).filter((c) => c.products.length).map((c) => (
          <section className="section" key={c.id}>
            <div className="section-head">
              <div>
                <h2 className="section-title">🪔 {nameOf(c)}</h2>
                {c.description && <p className="muted">{c.description}</p>}
              </div>
            </div>
            <div className="scroller">
              {c.products.map((p) => <div className="scroller-item" key={p.id}><ProductCard p={p} /></div>)}
            </div>
          </section>
        ))}

        <section className="section">
          <div className="section-head">
            <h2 className="section-title">{t('featured')}</h2>
            <Link to="/flowers" className="link">See all →</Link>
          </div>
          {featured.loading ? <Spinner /> : <ProductGrid products={featured.data?.products} />}
        </section>

        <Link to="/event-planner" className="banner banner-event">
          <span className="banner-emoji" aria-hidden="true">💍🛕🎉</span>
          <span>
            <strong>{t('event_planner')}</strong>
            <span>{t('event_planner_sub')}</span>
          </span>
          <span className="banner-cta">Plan now →</span>
        </Link>

        <section className="section">
          <h2 className="section-title">{t('all_categories')}</h2>
          <div className="cat-list">
            {(cats.data || []).map((c) => (
              <Link key={c.id} to={c.slug === 'custom-bulk' ? '/event-planner' : `/flowers/${c.slug}`} className="cat-chip">
                <span aria-hidden="true">{c.icon}</span> {nameOf(c)}
              </Link>
            ))}
          </div>
        </section>

        <section className="trust">
          <div><span>🌿</span><strong>Fresh every morning</strong><small>Stock updated daily</small></div>
          <div><span>🕘</span><strong>Pick your time</strong><small>Express or time slot</small></div>
          <div><span>🤝</span><strong>No silent swaps</strong><small>We ask before substituting</small></div>
          <div><span>💵</span><strong>Cash or UPI</strong><small>Pay on delivery</small></div>
        </section>
      </div>
    </div>
  );
}

function ReorderStrip() {
  const { t } = useApp();
  const orders = useFetch('/me/orders');
  const { reorder, busy } = useReorder();
  const recent = (orders.data || []).filter((o) => !['cancelled', 'rejected'].includes(o.status)).slice(0, 3);
  if (!recent.length) return null;

  return (
    <section className="section">
      <h2 className="section-title">🔁 {t('reorder_title')}</h2>
      <div className="reorder-list">
        {recent.map((o) => (
          <div key={o.id} className="card reorder-card">
            <div>
              <strong>{o.items?.slice(0, 2).map((i) => i.name).join(', ')}{o.items?.length > 2 ? ` +${o.items.length - 2}` : ''}</strong>
              <p className="muted small">{fmtDate(o.created_at)} · {inr(o.total)} · {STATUS_TEXT[o.status]}</p>
            </div>
            <button className="btn btn-primary btn-sm" onClick={() => reorder(o.id)} disabled={busy === o.id}>{busy === o.id ? '…' : t('reorder')}</button>
          </div>
        ))}
      </div>
    </section>
  );
}
