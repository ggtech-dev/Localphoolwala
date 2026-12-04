import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useLoad, Loading, ErrorMsg, useAction, useAlerts } from '../core.jsx';
import { inr, fmtDate, fmtDateTime } from '../format.js';

const STATUS = { new: 'New', in_review: 'In review', quoted: 'Quoted', accepted: 'Customer accepted', declined: 'Declined', converted: 'Order created', closed: 'Closed' };

export function EnquiriesPage() {
  const [status, setStatus] = useState('');
  const { version } = useAlerts();
  const list = useLoad(`/enquiries${status ? `?status=${status}` : ''}`);
  useEffect(() => { if (version) list.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <div className="page-head"><h1>Event & bulk enquiries</h1></div>
      <div className="toolbar">
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">All</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorMsg error={list.error} /> : (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th>#</th><th>Customer</th><th>Occasion</th><th>Event date</th><th className="num">Budget</th><th>Status</th></tr></thead>
            <tbody>
              {list.data.map((e) => (
                <tr key={e.id} className={e.status === 'new' || e.status === 'accepted' ? 'row-new' : ''}>
                  <td><Link to={`/enquiries/${e.id}`}>#{e.id}</Link><div className="small muted">{fmtDateTime(e.created_at)}</div></td>
                  <td>{e.name}<div className="small muted">{e.phone}</div></td>
                  <td>{e.occasion}{e.guest_count ? <div className="small muted">{e.guest_count} guests</div> : null}</td>
                  <td>{e.event_date ? fmtDate(e.event_date) : '—'}</td>
                  <td className="num">{e.budget ? inr(e.budget) : '—'}</td>
                  <td><span className={`status enq-${e.status}`}>{STATUS[e.status]}</span></td>
                </tr>
              ))}
              {!list.data.length && <tr><td colSpan={6} className="center muted">No enquiries.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function EnquiryDetailPage() {
  const { id } = useParams();
  const e = useLoad(`/enquiries/${id}`);
  const { busy, run } = useAction();
  const [items, setItems] = useState([{ name: '', quantity: 1, unit_price: '' }]);
  const [quote, setQuote] = useState({ delivery_fee: 0, notes: '', valid_until: '' });
  const [conv, setConv] = useState(null);

  if (e.loading && !e.data) return <Loading />;
  if (e.error) return <ErrorMsg error={e.error} />;
  const enq = e.data;
  const total = items.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.unit_price || 0), 0) + Number(quote.delivery_fee || 0);
  const conversion = conv || { delivery_date: enq.event_date || '', delivery_time: '08:00', address_line: enq.location || '', pincode: '', city: 'Hyderabad', payment_method: 'cod' };

  const setStatus = async (status) => { if (await run(() => api(`/enquiries/${id}`, { method: 'PATCH', body: { status } }), 'Status updated')) e.reload(); };
  const sendQuote = async () => {
    const body = { ...quote, delivery_fee: Number(quote.delivery_fee || 0), items: items.filter((i) => i.name).map((i) => ({ name: i.name, quantity: Number(i.quantity), unit_price: Number(i.unit_price) })) };
    if (await run(() => api(`/enquiries/${id}/quotations`, { method: 'POST', body }), 'Quotation sent to customer')) e.reload();
  };
  const convert = async () => {
    const r = await run(() => api(`/enquiries/${id}/convert`, { method: 'POST', body: conversion }), 'Confirmed order created');
    if (r) e.reload();
  };

  return (
    <div>
      <div className="page-head">
        <div><Link to="/enquiries" className="small">← Enquiries</Link><h1>Enquiry #{enq.id} <span className={`status enq-${enq.status}`}>{STATUS[enq.status]}</span></h1></div>
        <div className="row-gap">
          {['new'].includes(enq.status) && <button className="btn btn-ghost" onClick={() => setStatus('in_review')} disabled={busy}>Mark in review</button>}
          {!['converted', 'closed'].includes(enq.status) && <button className="btn btn-ghost" onClick={() => setStatus('closed')} disabled={busy}>Close</button>}
        </div>
      </div>
      <div className="two-col">
        <section className="card pad">
          <h2>Request</h2>
          <p><strong>{enq.name}</strong> · <a href={`tel:${enq.phone}`}>{enq.phone}</a> · <a href={`https://wa.me/91${enq.phone}`} target="_blank" rel="noreferrer">WhatsApp</a></p>
          <p>{enq.occasion}{enq.event_date ? ` on ${fmtDate(enq.event_date)}` : ''}{enq.guest_count ? ` · ${enq.guest_count} guests` : ''}{enq.budget ? ` · budget ${inr(enq.budget)}` : ''}</p>
          {enq.location && <p>📍 {enq.location}</p>}
          <p className="pre">{enq.requested_items}</p>
          {enq.reference_image_url && <a href={enq.reference_image_url} target="_blank" rel="noreferrer"><img src={enq.reference_image_url} alt="Reference" className="ref-img" /></a>}
          {enq.order && <div className="alert alert-success">Order <Link to={`/orders/${enq.order.id}`}>{enq.order.order_number}</Link> created.</div>}
        </section>

        <section className="stack">
          {enq.quotations.length > 0 && (
            <div className="card pad">
              <h2>Quotations</h2>
              {enq.quotations.map((q) => (
                <div key={q.id} className="quote">
                  <div className="row-between"><strong>{inr(q.amount)}</strong><span className={`status q-${q.status}`}>{q.status}</span></div>
                  <ul className="small">{q.items.map((it, i) => <li key={i}>{it.name} × {it.quantity} @ {inr(it.unit_price)}</li>)}</ul>
                  <div className="small muted">{fmtDateTime(q.created_at)} by {q.created_by_name}{q.valid_until ? ` · valid until ${fmtDate(q.valid_until)}` : ''}</div>
                </div>
              ))}
            </div>
          )}

          {enq.status === 'accepted' && !enq.order && (
            <div className="card pad highlight">
              <h2>Confirm & create order</h2>
              <p className="small">The customer accepted the quotation. Confirm the delivery details to create a real order.</p>
              <div className="form-grid">
                <label className="field"><span>Delivery date</span><input type="date" value={conversion.delivery_date} onChange={(ev) => setConv({ ...conversion, delivery_date: ev.target.value })} /></label>
                <label className="field"><span>Time</span><input type="time" value={conversion.delivery_time} onChange={(ev) => setConv({ ...conversion, delivery_time: ev.target.value })} /></label>
                <label className="field span-2"><span>Venue address</span><input value={conversion.address_line} onChange={(ev) => setConv({ ...conversion, address_line: ev.target.value })} /></label>
                <label className="field"><span>City</span><input value={conversion.city} onChange={(ev) => setConv({ ...conversion, city: ev.target.value })} /></label>
                <label className="field"><span>Pincode</span><input value={conversion.pincode} maxLength={6} onChange={(ev) => setConv({ ...conversion, pincode: ev.target.value.replace(/\D/g, '') })} /></label>
                <label className="field"><span>Payment</span><select value={conversion.payment_method} onChange={(ev) => setConv({ ...conversion, payment_method: ev.target.value })}><option value="cod">Cash</option><option value="upi">UPI</option></select></label>
              </div>
              <button className="btn btn-primary" disabled={busy || !conversion.delivery_date || conversion.pincode.length !== 6 || conversion.address_line.length < 3} onClick={convert}>Create confirmed order</button>
            </div>
          )}

          {!['converted', 'closed', 'accepted'].includes(enq.status) && (
            <div className="card pad">
              <h2>{enq.quotations.length ? 'Send a revised quotation' : 'Send quotation'}</h2>
              {items.map((it, i) => (
                <div key={i} className="row-gap option-row">
                  <input placeholder="Item (e.g. Varmala pair)" value={it.name} onChange={(ev) => setItems((s) => s.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)))} />
                  <input type="number" className="w-70" min="1" value={it.quantity} onChange={(ev) => setItems((s) => s.map((x, j) => (j === i ? { ...x, quantity: ev.target.value } : x)))} aria-label="Quantity" />
                  <input type="number" className="w-90" min="0" placeholder="₹ each" value={it.unit_price} onChange={(ev) => setItems((s) => s.map((x, j) => (j === i ? { ...x, unit_price: ev.target.value } : x)))} aria-label="Unit price" />
                  <button type="button" className="icon-btn" onClick={() => setItems((s) => s.filter((_, j) => j !== i))} aria-label="Remove">✕</button>
                </div>
              ))}
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setItems((s) => [...s, { name: '', quantity: 1, unit_price: '' }])}>+ Item</button>
              <div className="form-grid mt">
                <label className="field"><span>Delivery / setup (₹)</span><input type="number" min="0" value={quote.delivery_fee} onChange={(ev) => setQuote({ ...quote, delivery_fee: ev.target.value })} /></label>
                <label className="field"><span>Valid until</span><input type="date" value={quote.valid_until} onChange={(ev) => setQuote({ ...quote, valid_until: ev.target.value })} /></label>
                <label className="field span-2"><span>Notes to customer</span><textarea rows={2} value={quote.notes} onChange={(ev) => setQuote({ ...quote, notes: ev.target.value })} /></label>
              </div>
              <p><strong>Total: {inr(total)}</strong></p>
              <button className="btn btn-primary" disabled={busy || !items.some((i) => i.name && Number(i.unit_price) >= 0 && i.unit_price !== '')} onClick={sendQuote}>Send quotation</button>
              <p className="small muted">The customer sees it in their account and can accept or decline. You then confirm it here before it becomes an order.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
