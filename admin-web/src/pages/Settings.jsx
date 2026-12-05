import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useLoad, Loading, ErrorMsg, useAction, useAdmin, Modal } from '../core.jsx';
import { inr, fmtDate, fmtDateTime, STATUS_TEXT } from '../format.js';

export function SettingsPage() {
  const { can, admin } = useAdmin();
  const s = useLoad('/settings');
  const [form, setForm] = useState(null);
  const { busy, run } = useAction();
  useEffect(() => { if (s.data) setForm(structuredClone(s.data.settings)); }, [s.data]);

  if (s.loading && !s.data) return <Loading />;
  if (s.error) return <ErrorMsg error={s.error} />;
  if (!form) return null;
  const owner = can('owner');
  const fruits = s.data.departments.find((d) => d.code === 'fruits');

  const set = (section, key) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'number' ? Number(e.target.value) : e.target.value;
    setForm((f) => ({ ...f, [section]: { ...f[section], [key]: v } }));
  };
  const setPay = (m, key) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, payments: { ...f.payments, [m]: { ...f.payments[m], [key]: v } } }));
  };
  const save = async () => {
    const { store, hours, ordering, payments } = form;
    const body = {
      store, hours, ordering,
      payments: { cod: { enabled: payments.cod.enabled, label: payments.cod.label }, upi: { enabled: payments.upi.enabled, label: payments.upi.label, upi_id: payments.upi.upi_id, payee_name: payments.upi.payee_name, instructions: payments.upi.instructions } },
    };
    if (await run(() => api('/settings', { method: 'PUT', body }), 'Settings saved')) s.reload();
  };
  const toggleFruits = async () => {
    const on = !fruits.is_enabled;
    if (!window.confirm(on ? 'Turn ON the Fruits tab? Customers will see and order fruit products.' : 'Turn OFF the Fruits tab? Fruit pages and combos will be hidden from customers.')) return;
    if (await run(() => api('/departments/fruits', { method: 'PUT', body: { is_enabled: on } }), on ? 'Fruits tab is live' : 'Fruits tab hidden')) s.reload();
  };

  return (
    <div className="stack">
      <div className="page-head"><h1>Settings</h1>{owner && <button className="btn btn-primary" onClick={save} disabled={busy}>Save settings</button>}</div>
      {!owner && <p className="muted small">Only the owner can change store settings.</p>}

      <section className="card pad highlight">
        <div className="row-between">
          <div>
            <h2>🍎 Fruits feature (Phase 2)</h2>
            <p className="small muted">When off, customers do not see the Fruits tab, fruit products or flower+fruit combos. You can still prepare fruit products, prices and stock.</p>
          </div>
          <button className={`btn ${fruits.is_enabled ? 'btn-danger-ghost' : 'btn-primary'}`} disabled={!owner || busy} onClick={toggleFruits}>
            {fruits.is_enabled ? 'Turn Fruits OFF' : 'Turn Fruits ON'}
          </button>
        </div>
        <p><strong>Status: {fruits.is_enabled ? '🟢 Live for customers' : '⚪ Hidden'}</strong></p>
      </section>

      <fieldset disabled={!owner} className="stack plain-fieldset">
        <section className="card pad">
          <h2>Store</h2>
          <div className="form-grid">
            <label className="field"><span>Store name</span><input value={form.store.name} onChange={set('store', 'name')} /></label>
            <label className="field"><span>Support phone</span><input value={form.store.support_phone} onChange={set('store', 'support_phone')} /></label>
            <label className="field span-2"><span>Tagline (home page)</span><input value={form.store.tagline} onChange={set('store', 'tagline')} /></label>
            <label className="field"><span>WhatsApp</span><input value={form.store.support_whatsapp} onChange={set('store', 'support_whatsapp')} /></label>
            <label className="field"><span>Support email</span><input value={form.store.support_email} onChange={set('store', 'support_email')} /></label>
            <label className="field span-2"><span>Shop notice — shown first in the scrolling strip at the top of the shop (leave empty for none)</span><input maxLength={200} placeholder="e.g. 🏷️ Prices will be updated soon" value={form.store.notice || ''} onChange={set('store', 'notice')} /></label>
          </div>
        </section>

        <section className="card pad">
          <h2>Hours & order limits</h2>
          <div className="form-grid three">
            <label className="field"><span>Opens (IST)</span><input type="time" value={form.hours.open_time} onChange={set('hours', 'open_time')} /></label>
            <label className="field"><span>Closes (IST)</span><input type="time" value={form.hours.close_time} onChange={set('hours', 'close_time')} /></label>
            <label className="field"><span>Book up to (days ahead)</span><input type="number" min="0" max="90" value={form.ordering.max_days_ahead} onChange={set('ordering', 'max_days_ahead')} /></label>
            <label className="field"><span>Max orders per day</span><input type="number" min="1" value={form.ordering.max_orders_per_day} onChange={set('ordering', 'max_orders_per_day')} /></label>
            <label className="field"><span>Express orders per day</span><input type="number" min="0" value={form.ordering.asap_daily_capacity} onChange={set('ordering', 'asap_daily_capacity')} /></label>
            <label className="check"><input type="checkbox" checked={form.ordering.asap_enabled} onChange={set('ordering', 'asap_enabled')} /> Express delivery enabled</label>
            <label className="check"><input type="checkbox" checked={form.ordering.first_order_free_delivery !== false} onChange={set('ordering', 'first_order_free_delivery')} /> 🎉 Offer: free delivery on a customer's first order (once per mobile number) — also shows the scrolling offer strip on the shop</label>
          </div>
        </section>

        <section className="card pad">
          <h2>Payment methods</h2>
          <p className="small muted">Online payment gateways can be added later without changing the order flow.</p>
          <div className="form-grid">
            <label className="check"><input type="checkbox" checked={form.payments.cod.enabled} onChange={setPay('cod', 'enabled')} /> Cash on delivery</label>
            <label className="field"><span>Label</span><input value={form.payments.cod.label} onChange={setPay('cod', 'label')} /></label>
            <label className="check"><input type="checkbox" checked={form.payments.upi.enabled} onChange={setPay('upi', 'enabled')} /> UPI (manual verification)</label>
            <label className="field"><span>Label</span><input value={form.payments.upi.label} onChange={setPay('upi', 'label')} /></label>
            <label className="field"><span>UPI ID</span><input value={form.payments.upi.upi_id} onChange={setPay('upi', 'upi_id')} /></label>
            <label className="field"><span>Payee name</span><input value={form.payments.upi.payee_name} onChange={setPay('upi', 'payee_name')} /></label>
            <label className="field span-2"><span>Instructions shown to customers</span><textarea rows={2} value={form.payments.upi.instructions} onChange={setPay('upi', 'instructions')} /></label>
          </div>
        </section>
      </fieldset>

      {owner && <AdminUsers me={admin} />}
      <ChangePassword />
    </div>
  );
}

function AdminUsers({ me }) {
  const list = useLoad('/admin-users');
  const [add, setAdd] = useState(null);
  const { busy, run } = useAction();
  const patch = async (u, body, msg) => { if (await run(() => api(`/admin-users/${u.id}`, { method: 'PATCH', body }), msg)) list.reload(); };
  const create = async () => { if (await run(() => api('/admin-users', { method: 'POST', body: add }), 'Admin added')) { setAdd(null); list.reload(); } };
  return (
    <section className="card pad">
      <div className="row-between"><h2>Admin users</h2><button className="btn btn-sm btn-primary" onClick={() => setAdd({ email: '', name: '', role: 'staff', password: '' })}>+ Add admin</button></div>
      <p className="small muted"><strong>Owner</strong>: everything. <strong>Manager</strong>: products, delivery, enquiries, reports. <strong>Staff</strong>: orders and stock only.</p>
      {list.data && (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Name</th><th>Role</th><th>Last sign-in</th><th>Active</th><th /></tr></thead>
          <tbody>
            {list.data.map((u) => (
              <tr key={u.id} className={u.is_active ? '' : 'row-muted'}>
                <td>{u.name}<div className="small muted">{u.email}</div></td>
                <td>
                  <select value={u.role} disabled={u.id === me.id || busy} onChange={(e) => patch(u, { role: e.target.value }, 'Role changed')}>
                    <option value="owner">Owner</option><option value="manager">Manager</option><option value="staff">Staff</option>
                  </select>
                </td>
                <td className="small">{u.last_login_at ? fmtDateTime(u.last_login_at) : 'Never'}</td>
                <td>{u.is_active ? 'Yes' : 'No'}</td>
                <td className="nowrap">
                  {u.id !== me.id && <button className="btn btn-xs btn-ghost" onClick={() => patch(u, { is_active: !u.is_active }, u.is_active ? 'Deactivated' : 'Activated')}>{u.is_active ? 'Deactivate' : 'Activate'}</button>}{' '}
                  {u.id !== me.id && <button className="btn btn-xs btn-ghost" onClick={() => { const p = window.prompt(`New password for ${u.name} (8+ characters)`); if (p) patch(u, { password: p }, 'Password reset'); }}>Reset password</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {add && (
        <Modal title="Add admin" onClose={() => setAdd(null)}>
          <div className="form-grid">
            <label className="field"><span>Name</span><input value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} /></label>
            <label className="field"><span>Email</span><input type="email" value={add.email} onChange={(e) => setAdd({ ...add, email: e.target.value })} /></label>
            <label className="field"><span>Role</span><select value={add.role} onChange={(e) => setAdd({ ...add, role: e.target.value })}><option value="staff">Staff</option><option value="manager">Manager</option><option value="owner">Owner</option></select></label>
            <label className="field"><span>Temporary password (8+)</span><input type="password" autoComplete="new-password" value={add.password} onChange={(e) => setAdd({ ...add, password: e.target.value })} /></label>
          </div>
          <div className="modal-actions"><button className="btn btn-ghost" onClick={() => setAdd(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || add.password.length < 8} onClick={create}>Add</button></div>
        </Modal>
      )}
    </section>
  );
}

function ChangePassword() {
  const [f, setF] = useState({ current_password: '', new_password: '', confirm: '' });
  const { busy, run } = useAction();
  const submit = async (e) => {
    e.preventDefault();
    if (f.new_password !== f.confirm) return window.alert('New passwords do not match');
    if (await run(() => api('/auth/change-password', { method: 'POST', body: { current_password: f.current_password, new_password: f.new_password } }), 'Password changed')) setF({ current_password: '', new_password: '', confirm: '' });
  };
  return (
    <section className="card pad">
      <h2>Change my password</h2>
      <form className="form-grid three" onSubmit={submit}>
        <label className="field"><span>Current</span><input type="password" autoComplete="current-password" value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} required /></label>
        <label className="field"><span>New (8+)</span><input type="password" autoComplete="new-password" value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} required minLength={8} /></label>
        <label className="field"><span>Confirm</span><input type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required /></label>
        <div><button className="btn btn-primary" disabled={busy}>Change password</button></div>
      </form>
    </section>
  );
}

export function CustomersPage() {
  const [q, setQ] = useState('');
  const list = useLoad(`/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const [open, setOpen] = useState(null);
  const detail = useLoad(open ? `/customers/${open}` : null, [open]);
  return (
    <div>
      <div className="page-head"><h1>Customers</h1></div>
      <div className="toolbar"><input type="search" placeholder="Phone or name" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorMsg error={list.error} /> : (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th>Customer</th><th>Orders</th><th className="num">Delivered value</th><th>Last order</th><th>Joined</th></tr></thead>
            <tbody>
              {list.data.map((c) => (
                <tr key={c.id}>
                  <td><button className="link" onClick={() => setOpen(c.id)}>{c.name || '—'}</button><div className="small muted">{c.phone}</div></td>
                  <td>{c.orders}</td>
                  <td className="num">{inr(c.lifetime_value)}</td>
                  <td>{c.last_order_at ? fmtDate(c.last_order_at) : '—'}</td>
                  <td>{fmtDate(c.created_at)}</td>
                </tr>
              ))}
              {!list.data.length && <tr><td colSpan={5} className="center muted">No customers yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {open && (
        <Modal title="Customer" onClose={() => setOpen(null)} wide>
          {detail.loading ? <Loading /> : detail.data && (
            <>
              <p><strong>{detail.data.name || '—'}</strong> · <a href={`tel:${detail.data.phone}`}>{detail.data.phone}</a>{detail.data.email ? ` · ${detail.data.email}` : ''} · prefers {detail.data.preferred_language === 'te' ? 'Telugu' : 'English'}</p>
              <h3>Addresses</h3>
              <ul className="plain small">{detail.data.addresses.map((a) => <li key={a.id}>{a.label}: {a.line1}, {a.city} {a.pincode}</li>)}</ul>
              <h3>Orders</h3>
              <div className="table-wrap"><table className="table"><tbody>{detail.data.orders.map((o) => <tr key={o.id}><td><Link to={`/orders/${o.id}`} onClick={() => setOpen(null)}>{o.order_number}</Link></td><td>{STATUS_TEXT[o.status]}</td><td>{fmtDate(o.delivery_date)}</td><td className="num">{inr(o.total)}</td></tr>)}</tbody></table></div>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
