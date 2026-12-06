import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useLoad, Loading, ErrorMsg, useAction, useAlerts } from '../core.jsx';
import { inr, fmtDate, fmtDateTime } from '../format.js';

export const REVIEW_TAGS = {
  fresh: '🌸 Fresh flowers', on_time: '⏰ On time', good_packing: '🎁 Good packing', polite: '🙂 Polite delivery', good_price: '💰 Good price',
  late: '🐢 Late', not_fresh: '🥀 Not fresh', wrong_item: '❌ Wrong item', poor_packing: '📦 Poor packing', too_costly: '💸 Too costly',
};
const BAD_TAGS = ['late', 'not_fresh', 'wrong_item', 'poor_packing', 'too_costly'];

export const Stars = ({ n, big }) => (
  <span className={`stars${big ? ' stars-big' : ''} stars-${n <= 2 ? 'low' : n === 3 ? 'mid' : 'high'}`} aria-label={`${n} of 5 stars`}>
    {'★'.repeat(n)}<span className="stars-off">{'★'.repeat(5 - n)}</span>
  </span>
);

const FILTERS = [['all', 'All'], ['unseen', 'Not read'], ['low', '1–2 stars'], ['suggestions', 'With suggestion']];

export function ReviewsPage() {
  const [filter, setFilter] = useState('all');
  const [rating, setRating] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const { version, refreshPending } = useAlerts();
  const { busy, run } = useAction();
  const list = useLoad(`/reviews?filter=${filter}${rating ? `&rating=${rating}` : ''}${search ? `&q=${encodeURIComponent(search)}` : ''}`);
  useEffect(() => { if (version) list.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => setSearch(q.trim()), 350); return () => clearTimeout(t); }, [q]);

  const markSeen = async (id) => {
    if (await run(() => api(`/reviews/${id}/seen`, { method: 'POST' }))) { list.reload(); refreshPending(); }
  };
  const markAll = async () => {
    if (await run(() => api('/reviews/seen-all', { method: 'POST' }), 'All reviews marked as read')) { list.reload(); refreshPending(); }
  };

  const s = list.data?.summary;
  return (
    <div>
      <div className="page-head row-between">
        <h1>Customer reviews</h1>
        {s?.unseen > 0 && <button className="btn btn-sm btn-ghost" onClick={markAll} disabled={busy}>✓ Mark all {s.unseen} as read</button>}
      </div>
      <p className="muted small">What customers said after delivery. Only you see these — they are not shown on the shop.</p>

      {s && (
        <div className="stats">
          <div className="card stat stat-good">
            <span className="stat-label">Average rating</span>
            <strong className="stat-value">{s.total ? `${s.average} ★` : '—'}</strong>
            <span className="stat-sub">{s.total} review{s.total === 1 ? '' : 's'}{s.delivered_orders ? ` from ${s.delivered_orders} delivered orders (${Math.round((s.total / s.delivered_orders) * 100)}%)` : ''}</span>
          </div>
          <div className="card stat review-bars">
            {[5, 4, 3, 2, 1].map((n) => (
              <button key={n} type="button" className={`bar-row${String(n) === rating ? ' on' : ''}`} onClick={() => setRating(String(n) === rating ? '' : String(n))} title={`Show ${n}-star reviews`}>
                <span>{n}★</span>
                <span className="bar"><span style={{ width: `${s.total ? (s[`s${n}`] / s.total) * 100 : 0}%` }} className={n <= 2 ? 'low' : ''} /></span>
                <span className="small muted">{s[`s${n}`]}</span>
              </button>
            ))}
          </div>
          <div className={`card stat ${s.low ? 'stat-bad' : 'stat-muted'}`}>
            <span className="stat-label">Unhappy (1–2 ★)</span>
            <strong className="stat-value">{s.low}</strong>
            <span className="stat-sub">Call them back — it wins customers back</span>
          </div>
          <div className="card stat stat-muted">
            <span className="stat-label">Most said</span>
            <span className="tag-cloud">
              {s.tags.slice(0, 6).map((t) => <span key={t.tag} className={`rv-tag${BAD_TAGS.includes(t.tag) ? ' bad' : ''}`}>{REVIEW_TAGS[t.tag] || t.tag} · {t.n}</span>)}
              {!s.tags.length && <span className="muted small">—</span>}
            </span>
          </div>
        </div>
      )}

      <div className="toolbar">
        {FILTERS.map(([k, label]) => (
          <button key={k} type="button" className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>
            {label}{s && k !== 'all' ? ` (${k === 'unseen' ? s.unseen : k === 'low' ? s.low : s.suggestions})` : ''}
          </button>
        ))}
        {rating && <button type="button" className="chip on" onClick={() => setRating('')}>{rating}★ only ✕</button>}
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, order, words…" aria-label="Search reviews" />
      </div>

      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorMsg error={list.error} /> : (
        <div className="review-list">
          {list.data.reviews.map((r) => <ReviewCard key={r.id} r={r} onSeen={() => markSeen(r.id)} busy={busy} onSaved={list.reload} />)}
          {!list.data.reviews.length && <div className="card pad center muted">No reviews here yet.</div>}
        </div>
      )}
    </div>
  );
}

function ReviewCard({ r, onSeen, busy, onSaved }) {
  const [note, setNote] = useState(r.admin_note || '');
  const [editing, setEditing] = useState(false);
  const { busy: saving, run } = useAction();
  const name = r.customer_name || r.contact_name || 'Customer';
  const phone = r.customer_phone || '';
  const wa = phone.replace(/\D/g, '');
  const save = async () => {
    if (await run(() => api(`/reviews/${r.id}/note`, { method: 'PUT', body: { admin_note: note } }), 'Note saved')) { setEditing(false); onSaved(); }
  };
  return (
    <div className={`card pad review-card${r.seen_at ? '' : ' unseen'}${r.rating <= 2 ? ' low' : ''}`}>
      <div className="review-head">
        <div>
          <strong className="review-name">👤 {name}</strong>
          {phone && <> · <a href={`tel:${phone}`}>{phone}</a></>}
          <div className="small muted">
            Order <Link to={`/orders/${r.order_id}`}>{r.order_number}</Link> · {inr(r.total)} · delivered {fmtDate(r.delivery_date)}
          </div>
        </div>
        <div className="review-right">
          <Stars n={r.rating} big />
          <div className="small muted">{fmtDateTime(r.created_at)}{r.updated_at && new Date(r.updated_at) - new Date(r.created_at) > 60000 ? ' (edited)' : ''}</div>
        </div>
      </div>
      {r.items && <p className="small muted review-items">🧺 {r.items}</p>}
      {r.tags?.length > 0 && <div className="tag-cloud">{r.tags.map((t) => <span key={t} className={`rv-tag${BAD_TAGS.includes(t) ? ' bad' : ''}`}>{REVIEW_TAGS[t] || t}</span>)}</div>}
      {r.comment && <blockquote className="review-text">💬 {r.comment}</blockquote>}
      {r.suggestion && <blockquote className="review-text review-suggest"><strong>💡 Suggestion:</strong> {r.suggestion}</blockquote>}
      {!r.comment && !r.suggestion && !r.tags?.length && <p className="small muted">(Stars only, no words)</p>}

      {editing ? (
        <div className="review-edit">
          <textarea rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Your note: e.g. called and gave 10% off next order" />
          <div className="row-gap">
            <button className="btn btn-sm btn-primary" onClick={save} disabled={saving}>Save note</button>
            <button className="btn btn-sm btn-ghost" onClick={() => { setNote(r.admin_note || ''); setEditing(false); }}>Cancel</button>
          </div>
        </div>
      ) : r.admin_note ? <p className="small review-note">📝 {r.admin_note}</p> : null}

      <div className="review-actions">
        {!r.seen_at ? <button className="btn btn-sm btn-primary" onClick={onSeen} disabled={busy}>✓ Mark as read</button>
          : <span className="small muted">✓ Read{r.seen_by_name ? ` by ${r.seen_by_name}` : ''}</span>}
        {!editing && <button className="btn btn-sm btn-ghost" onClick={() => setEditing(true)}>📝 {r.admin_note ? 'Edit note' : 'Add note'}</button>}
        {wa && <a className="btn btn-sm btn-ghost" target="_blank" rel="noreferrer" href={`https://wa.me/${wa.length === 10 ? `91${wa}` : wa}?text=${encodeURIComponent(`Hi ${name}, thank you for your feedback on order ${r.order_number} from LocalPhoolwala.`)}`}>💬 WhatsApp</a>}
      </div>
    </div>
  );
}
