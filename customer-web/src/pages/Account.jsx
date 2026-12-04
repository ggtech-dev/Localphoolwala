import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../store.jsx';
import { useFetch, SignInForm, ChangePassword, Spinner, ErrorBox, AppCard } from '../components.jsx';
import { Icon } from '../icons.jsx';
import { inr, fmtDate } from '../format.js';

export function LoginPage() {
  const { customer } = useApp();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = params.get('next') || '/account';
  if (customer) return <Navigate to={next.startsWith('/') ? next : '/account'} replace />;
  return (
    <div className="container page narrow">
      <h1>Welcome</h1>
      <p className="muted">Sign in with your mobile number and password to book flowers, track orders and reorder quickly.</p>
      <SignInForm onDone={() => navigate(next.startsWith('/') ? next : '/account', { replace: true })} />
    </div>
  );
}

const ENQ_STATUS = { new: 'Received', in_review: 'In review', quoted: 'Quotation ready', accepted: 'Accepted — awaiting confirmation', declined: 'Declined', converted: 'Confirmed order', closed: 'Closed' };

export function AccountPage() {
  const { customer, setCustomer, authReady, signOut, lang, setLang, notify, t } = useApp();
  const navigate = useNavigate();
  const addresses = useFetch(customer ? '/me/addresses' : null, [customer?.id]);
  const enquiries = useFetch(customer ? '/me/enquiries' : null, [customer?.id]);
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);

  if (authReady && !customer) return <Navigate to="/login?next=/account" replace />;
  if (!customer) return <div className="container page"><Spinner /></div>;
  const f = form || { name: customer.name || '', email: customer.email || '' };

  const save = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      const c = await api('/me', { method: 'PATCH', body: { ...(f.name ? { name: f.name } : {}), email: f.email, preferred_language: lang } });
      setCustomer(c);
      setForm(null);
      notify('Profile saved');
    } catch (err) {
      setError(err.message);
    }
  };
  const removeAddress = async (id) => {
    await api(`/me/addresses/${id}`, { method: 'DELETE' });
    addresses.reload();
  };
  const respond = async (enq, q, decision) => {
    try {
      const r = await api(`/me/enquiries/${enq.id}/quotations/${q.id}/respond`, { method: 'POST', body: { decision } });
      notify(r.message);
      enquiries.reload();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="container page">
      <div className="row-between">
        <h1>{t('account')}</h1>
        <button className="btn btn-ghost btn-sm" onClick={() => { signOut(); navigate('/'); }}>{t('sign_out')}</button>
      </div>
      <AppCard />
      <div className="account-grid">
        <section className="card pad">
          <h2 className="h3">Profile</h2>
          <form className="stack" onSubmit={save}>
            <p className="muted small">Mobile: +91 {customer.phone}</p>
            <label className="field"><span>Name</span><input value={f.name} onChange={(e) => setForm({ ...f, name: e.target.value })} maxLength={80} /></label>
            <label className="field"><span>Email (optional)</span><input type="email" value={f.email} onChange={(e) => setForm({ ...f, email: e.target.value })} /></label>
            <label className="field"><span>Language</span>
              <select value={lang} onChange={(e) => setLang(e.target.value)}><option value="en">English</option><option value="te">తెలుగు</option></select>
            </label>
            {error && <ErrorBox message={error} />}
            <button className="btn btn-primary">Save</button>
          </form>
        </section>

        <section className="card pad">
          <h2 className="h3">Saved addresses</h2>
          {addresses.loading ? <Spinner /> : !addresses.data?.length ? <p className="muted">Addresses you use at checkout are saved here.</p> : (
            <ul className="plain-list">
              {addresses.data.map((a) => (
                <li key={a.id} className="row-between">
                  <span><strong>{a.label}</strong> · {a.contact_name}<br /><small className="muted">{a.line1}, {a.city} {a.pincode}</small></span>
                  <button className="link danger small" onClick={() => removeAddress(a.id)}>Delete</button>
                </li>
              ))}
            </ul>
          )}
          <Link to="/orders" className="btn btn-outline btn-block"><Icon name="package" size={18} /> {t('orders')}</Link>
        </section>

        <section className="card pad">
          <h2 className="h3">Password</h2>
          <p className="muted small">Changing your password signs you out on your other phones.</p>
          <ChangePassword />
        </section>
      </div>

      <section className="card pad">
        <div className="row-between"><h2 className="h3">Event & bulk requests</h2><Link to="/event-planner" className="link">New request →</Link></div>
        {enquiries.loading ? <Spinner /> : enquiries.error ? <ErrorBox message={enquiries.error} /> : !enquiries.data?.length ? <p className="muted">No requests yet.</p> : (
          <div className="stack">
            {enquiries.data.map((e) => {
              const latest = e.quotations?.[0];
              return (
                <div key={e.id} className="enq">
                  <div className="row-between">
                    <strong>{e.occasion}{e.event_date ? ` · ${fmtDate(e.event_date)}` : ''}</strong>
                    <span className="badge">{ENQ_STATUS[e.status]}</span>
                  </div>
                  <p className="small muted">{e.requested_items}</p>
                  {latest && (
                    <div className="quote-box">
                      <strong>Quotation: {inr(latest.amount)}</strong>
                      <ul className="small">{latest.items.map((it, i) => <li key={i}>{it.name} × {it.quantity} — {inr(it.unit_price * it.quantity)}</li>)}</ul>
                      {Number(latest.delivery_fee) > 0 && <p className="small">Delivery & setup: {inr(latest.delivery_fee)}</p>}
                      {latest.notes && <p className="small">{latest.notes}</p>}
                      {latest.valid_until && <p className="small muted">Valid until {fmtDate(latest.valid_until)}</p>}
                      {latest.status === 'sent' && (
                        <div className="row-gap">
                          <button className="btn btn-primary btn-sm" onClick={() => respond(e, latest, 'accepted')}>Accept quotation</button>
                          <button className="btn btn-ghost btn-sm" onClick={() => respond(e, latest, 'declined')}>Decline</button>
                        </div>
                      )}
                      {latest.status === 'accepted' && !e.order_id && <p className="small ok-text">Accepted. Our team will confirm the order and call you.</p>}
                    </div>
                  )}
                  {e.order_id && <Link to={`/orders/${e.order_id}`} className="link small">View confirmed order →</Link>}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
