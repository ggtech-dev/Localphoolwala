import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Async, Badge, Button, DataTable, Empty, Input, Modal, ReasonDialog, Segmented, Select, Textarea, Loading, ErrorBox, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle, useSession } from '@phoolwala/shared/shell.jsx';
import { money, fmtDay, fmtDateTime, km } from '@phoolwala/shared/format.js';
import { SubStatus, SubFacts, SubsReport, DropStatus, subColumns, subQty } from '@phoolwala/shared/subscriptions.jsx';
import { api } from '../api.js';

/*
 * Daily pooja flowers — monthly subscription.
 * New request → (call the customer if asked) → send the price for the whole period with the shop that makes the
 * packs, what the shop gets per pack and the morning rider → the customer pays by UPI (gives the UTR) or cash →
 * check the money and ACTIVATE → every chosen morning the shop packs and the rider delivers.
 */
const n = (v) => Number(v) || 0;

export default function Subscriptions({ onChange }) {
  useTitle('Daily flower subscriptions');
  const { user } = useSession();
  const [view, setView] = useState('requests');
  const [paying, setPaying] = useState(null);   // { shop, reload } while the manager records a payment to a shop
  return (
    <div className="stack">
      <div className="alert"><div>
        🌼 Customers ask for <b>daily pooja flowers</b> for 1 or 3 months (3 months = 5 % off). <b>Call them if they asked</b>, agree the price,
        choose the shop that makes the packs and the morning rider, and send the price. They pay by <b>UPI</b> (they give you the UTR — check it in the city account)
        or <b>cash</b>. Then <b>activate</b>: a delivery is planned for every chosen morning. Skipped days are added at the end automatically.
      </div></div>
      <Segmented value={view} onChange={setView} options={[
        { value: 'requests', label: 'Plans' },
        { value: 'drops', label: 'Morning drops' },
        { value: 'report', label: 'Report & shop dues' },
      ]} />
      {view === 'requests' && <Requests onChange={onChange} />}
      {view === 'drops' && <Drops />}
      {view === 'report' && <SubsReport api={api} path="/admin/subscriptions-report" filePrefix={`phoolwala_${user.franchise_code}`}
        onPayShop={user.role === 'manager' ? (shop, reload) => setPaying({ shop, reload }) : null} />}
      {paying && <PayShopDialog key={paying.shop.shop_id} shop={paying.shop} onClose={() => setPaying(null)} onPaid={() => { paying.reload(); setPaying(null); }} />}
    </div>
  );
}

function Requests({ onChange }) {
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState('new');
  const [q, setQ] = useState('');
  const st = useData(() => api.get(`/admin/subscriptions?tab=${tab}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`), [tab, q], { pollMs: 15000 });
  const openId = Number(params.get('id')) || null;
  const setOpen = (id) => setParams(id ? { id: String(id) } : {}, { replace: true });
  const c = st.data?.counts || {};
  return (
    <>
      <div className="row wrap between">
        <Segmented value={tab} onChange={setTab} options={[
          { value: 'new', label: 'New requests', count: n(c.new) },
          { value: 'payment', label: 'Price sent / paid', count: n(c.to_check) || n(c.payment) },
          { value: 'active', label: 'Active', count: n(c.active) },
          { value: 'ending', label: 'Ending in 5 days', count: n(c.ending) },
          { value: 'closed', label: 'Closed' },
          { value: 'all', label: 'All' },
        ]} />
        <input className="input" style={{ maxWidth: 240 }} type="search" placeholder="Search plan no., name, phone" aria-label="Search plans" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {n(c.call_me) > 0 && <div className="alert warn">📞 <b>{c.call_me}</b> customer{n(c.call_me) > 1 ? 's' : ''} asked for a call. Open the plan and tap “I called”.</div>}
      <Async state={st}>
        {(d) => (d.subscriptions.length
          ? <DataTable rows={d.subscriptions} onRowClick={(s) => setOpen(s.id)} columns={subColumns()} />
          : <Empty icon="🌼" title={tab === 'new' ? 'No new requests' : 'No plans here'}>Requests from the customer app’s “Daily pooja flowers” page appear under “New requests”.</Empty>)}
      </Async>
      <SubDrawer id={openId} onClose={() => setOpen(null)} onChanged={() => { st.reload(); onChange?.(); }} />
    </>
  );
}

function SubDrawer({ id, onClose, onChanged }) {
  const { user } = useSession();
  const st = useData(() => (id ? api.get(`/admin/subscriptions/${id}`) : Promise.resolve(null)), [id], { pollMs: id ? 20000 : 0 });
  const [declining, setDeclining] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [missing, setMissing] = useState(null);
  const [run, busy] = useAction();
  const s = st.data;
  const act = (fn, msg) => run(async () => { const x = await fn(); st.setData(x); onChanged(); return x; }, msg);
  const isManager = user.role === 'manager';

  return (
    <Modal open={Boolean(id)} wide title={s ? `${s.sub_no} · ${s.title}` : 'Subscription'} onClose={onClose}
      footer={s && ['requested', 'quoted', 'payment_review'].includes(s.status) ? <Button variant="danger secondary" onClick={() => setDeclining(true)}>Decline</Button>
        : s?.status === 'active' && isManager ? <Button variant="danger secondary" onClick={() => setStopping(true)}>Stop plan &amp; give money back</Button> : null}>
      {!s && st.loading && <Loading />}
      {!s && st.error && <ErrorBox error={st.error} onRetry={st.reload} />}
      {s && (
        <div className="stack">
          <div className="row wrap between">
            <div className="row wrap"><SubStatus s={s} />{s.status === 'active' && <Badge>{s.counts.delivered} delivered · {s.counts.left} left · {s.counts.skipped} skipped{s.counts.missed ? ` · ${s.counts.missed} missed` : ''}</Badge>}</div>
            <span className="muted small">Sent {fmtDateTime(s.created_at)}</span>
          </div>
          {s.call_me && !s.called_at && ['requested', 'quoted', 'payment_review', 'active'].includes(s.status) && (
            <div className="alert warn row wrap between">
              <span>📞 The customer asked for a call: <a href={`tel:${s.customer_phone}`}><b>{s.customer_phone}</b></a></span>
              <Button size="sm" loading={busy} onClick={() => act(() => api.post(`/admin/subscriptions/${s.id}/called`), 'Marked as called')}>✓ I called</Button>
            </div>
          )}
          <SubFacts s={s} />

          {['requested', 'quoted'].includes(s.status) && <QuoteForm key={`${s.id}-${s.quoted_at || ''}`} s={s} busy={busy} onSend={(body) => act(() => api.post(`/admin/subscriptions/${s.id}/quote`, body), 'Price sent to the customer')} />}

          {s.status === 'quoted' && (
            <div className="alert row wrap between">
              <span>Waiting for the customer to pay <b>{money(s.price, { exact: true })}</b>. Took <b>cash</b> in person? Activate now.</span>
              <ActivateButton s={s} cash busy={busy} onGo={(body) => act(() => api.post(`/admin/subscriptions/${s.id}/activate`, body), 'Plan activated — mornings planned')} />
            </div>
          )}
          {s.status === 'payment_review' && (
            <div className="alert success" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '.6rem' }}>
              <span>{s.pay_method === 'upi'
                ? <>💳 The customer says they paid <b>{money(s.price, { exact: true })}</b> by UPI · UTR <b className="mono">{s.pay_ref}</b>. Check this UTR in the city account, then activate.</>
                : <>💵 The customer will pay <b>{money(s.price, { exact: true })}</b> in cash. Collect it, then activate.</>}</span>
              <ActivateButton s={s} busy={busy} onGo={(body) => act(() => api.post(`/admin/subscriptions/${s.id}/activate`, body), 'Plan activated — mornings planned')} />
            </div>
          )}
          {s.status === 'active' && <TeamForm key={`${s.id}-${s.shop_id}-${s.agent_id}-${s.shop_pack_price}`} s={s} busy={busy} onSave={(body) => act(() => api.post(`/admin/subscriptions/${s.id}/team`, body), 'Shop / rider changed for the coming mornings')} />}

          {s.deliveries.length > 0 && (
            <div className="card flat">
              <h3>Mornings ({s.deliveries.length})</h3>
              <DataTable rows={s.deliveries} columns={[
                { key: 'day', label: 'Day', render: (d) => <span className="nowrap">{fmtDay(d.day)}</span> },
                { key: 'status', label: 'Status', render: (d) => <DropStatus status={d.status} /> },
                { key: 'shop_name', label: 'Shop', render: (d) => <span className="small">{d.shop_name}</span> },
                { key: 'agent_name', label: 'Rider', render: (d) => <span className="small">{d.agent_name || '–'}</span> },
                { key: 'shop_amount', label: 'Shop gets', num: true, render: (d) => money(d.shop_amount, { exact: true }) },
                { key: 'delivered_at', label: 'Done', render: (d) => <span className="small nowrap">{d.delivered_at ? fmtDateTime(d.delivered_at) : d.note || ''}</span> },
                { key: 'fix', label: '', render: (d) => (['planned', 'packed', 'missed'].includes(d.status) && String(d.day).slice(0, 10) <= new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) ? (
                  <span className="row nowrap">
                    <button type="button" className="btn sm secondary" disabled={busy} onClick={() => act(() => api.post(`/admin/subscription-deliveries/${d.id}/mark`, { status: 'delivered', note: 'Marked by the city team' }), 'Marked delivered')}>Delivered</button>
                    {d.status !== 'missed' && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => setMissing(d)}>Missed</button>}
                  </span>) : null) },
              ]} />
            </div>
          )}
        </div>
      )}
      <ReasonDialog open={declining} title={`Decline ${s?.sub_no || ''}`} confirmText="Decline" onClose={() => setDeclining(false)}
        presets={['No rider that early in this area yet', 'Address is outside our morning route', 'Customer could not be reached', 'Duplicate request']}
        onConfirm={(reason) => act(() => api.post(`/admin/subscriptions/${s.id}/decline`, { reason }), 'Request declined')} />
      <ReasonDialog open={Boolean(missing)} title={`Missed on ${missing ? fmtDay(missing.day) : ''}`} confirmText="Mark missed" onClose={() => setMissing(null)}
        presets={['Shop had no flowers', 'Rider could not come', 'Customer was not home']}
        onConfirm={(note) => act(() => api.post(`/admin/subscription-deliveries/${missing.id}/mark`, { status: 'missed', note }), 'Marked missed')} />
      {s && <StopDialog open={stopping} s={s} onClose={() => setStopping(false)} onStop={(body) => act(() => api.post(`/admin/subscriptions/${s.id}/stop`, body), 'Plan stopped')} />}
    </Modal>
  );
}

function QuoteForm({ s, busy, onSend }) {
  const firstShop = s.shop_id || s.shops.find((x) => x.has_items)?.id || s.shops[0]?.id || '';
  const [shopId, setShopId] = useState(String(firstShop));
  const shop = s.shops.find((x) => String(x.id) === shopId);
  // suggestion: 75 % of the price per morning (a bulk rate for the shop), or the shop's own app price if that is lower
  const suggestPack = (x) => {
    const bulk = Math.floor((Number(s.price || s.estimate) / s.deliveries_planned) * 0.75);
    const own = x?.pack_price && x.has_items === s.items.length ? Math.ceil(Number(x.pack_price)) : null;
    return String(own ? Math.min(own, bulk) : bulk);
  };
  const [packPrice, setPackPrice] = useState(s.shop_pack_price ? String(Number(s.shop_pack_price)) : suggestPack(shop));
  const [price, setPrice] = useState(s.price ? String(Number(s.price)) : String(Number(s.estimate)));
  const [agentId, setAgentId] = useState(String(s.agent_id || ''));
  const [message, setMessage] = useState(s.team_message || '');
  const shopTotal = n(packPrice) * s.deliveries_planned;
  const keep = n(price) - shopTotal;
  const problems = [];
  if (!shop) problems.push('choose the shop');
  if (!(n(packPrice) > 0)) problems.push("the shop's money per pack");
  if (!(n(price) > 0)) problems.push('the price');
  if (shopTotal > n(price)) problems.push('the shop’s money is more than the price');
  return (
    <div className="card flat stack">
      <div className="card-head"><h3>{s.status === 'quoted' ? 'Change the price' : 'Send the price'}</h3><span className="small muted">{s.deliveries_planned} mornings · {s.months === 3 ? '3 months, 5 % off already in the estimate' : '1 month'}</span></div>
      <div className="row wrap" style={{ alignItems: 'end' }}>
        <Select className="grow" label="1. Shop that makes the packs (call them first)" value={shopId} onChange={(e) => { setShopId(e.target.value); const x = s.shops.find((y) => String(y.id) === e.target.value); if (!s.shop_pack_price) setPackPrice(suggestPack(x)); }}
          options={[{ value: '', label: 'Choose a shop' }, ...s.shops.map((x) => ({ value: String(x.id), label: `${x.shop_name} · ${km(x.distance_km)} · ${x.has_items}/${s.items.length} flowers on menu${x.pack_price ? ` · ${money(x.pack_price, { exact: true })} a pack` : ''} · ${x.packs_tomorrow} packs tomorrow` }))]} />
        {shop && <a className="btn secondary" href={`tel:${shop.phone}`}>📞 Call {shop.owner_name} · {shop.phone}</a>}
      </div>
      <div className="grid-3">
        <Input label="2. Shop gets per pack (₹)" inputMode="decimal" value={packPrice} onChange={(e) => setPackPrice(e.target.value)}
          hint={shop?.pack_price ? `Shop's app prices for ${shop.has_items} of ${s.items.length} flowers: ${money(shop.pack_price, { exact: true })} — agree it on the phone` : 'Agree it with the shop on the phone'} />
        <Input label={`3. Price for the customer — whole ${s.months === 3 ? '3 months' : 'month'} (₹)`} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)}
          hint={`Estimate ${money(s.estimate)} · ${n(price) && s.deliveries_planned ? `${money(n(price) / s.deliveries_planned, { exact: true })} a morning` : ''}`} />
        <Select label="4. Morning rider (can choose later)" value={agentId} onChange={(e) => setAgentId(e.target.value)}
          options={[{ value: '', label: 'Choose later' }, ...s.agents.map((a) => ({ value: String(a.id), label: `${a.name} · ${a.distance_km != null ? km(a.distance_km) : '–'} · ${a.drops_tomorrow} drops tomorrow` }))]} />
      </div>
      <Textarea label="Message to the customer (optional)" rows={2} maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. As we discussed on the phone — fresh flowers by 7 am" />
      <div className="small muted">Shop gets {money(shopTotal, { exact: true })} ({s.deliveries_planned} × {money(n(packPrice), { exact: true })}) · <b>city keeps {money(keep, { exact: true })}</b></div>
      {problems.length > 0 && <div className="small" style={{ color: 'var(--red-700)' }}>Still needed: {problems.join(' · ')}</div>}
      <div><Button loading={busy} disabled={problems.length > 0} onClick={() => onSend({ price: n(price), shop_id: Number(shopId), shop_pack_price: n(packPrice), agent_id: agentId ? Number(agentId) : null, message: message.trim() || null })}>
        Send price {money(n(price), { exact: true })}</Button></div>
    </div>
  );
}

function ActivateButton({ s, cash = false, busy, onGo }) {
  const [agentId, setAgentId] = useState(String(s.agent_id || ''));
  return (
    <div className="row wrap" style={{ alignItems: 'end' }}>
      {!s.agent_id && <Select label="Morning rider" value={agentId} onChange={(e) => setAgentId(e.target.value)}
        options={[{ value: '', label: 'Choose the rider' }, ...s.agents.map((a) => ({ value: String(a.id), label: `${a.name} · ${a.drops_tomorrow} drops tomorrow` }))]} />}
      <Button loading={busy} disabled={!agentId} onClick={() => onGo({ agent_id: Number(agentId), cash_received: cash })}>
        {cash ? '💵 Cash received — activate' : s.pay_method === 'upi' ? '✅ UPI money received — activate' : '✅ Cash received — activate'}</Button>
    </div>
  );
}

function TeamForm({ s, busy, onSave }) {
  const [shopId, setShopId] = useState(String(s.shop_id));
  const [packPrice, setPackPrice] = useState(String(Number(s.shop_pack_price)));
  const [agentId, setAgentId] = useState(String(s.agent_id || ''));
  const changed = shopId !== String(s.shop_id) || n(packPrice) !== n(s.shop_pack_price) || agentId !== String(s.agent_id || '');
  return (
    <details className="card flat">
      <summary><b>Change shop or rider</b> <span className="muted small">— for the mornings not packed yet</span></summary>
      <div className="grid-3 mt" style={{ alignItems: 'end' }}>
        <Select label="Shop" value={shopId} onChange={(e) => setShopId(e.target.value)} options={s.shops.map((x) => ({ value: String(x.id), label: `${x.shop_name} · ${km(x.distance_km)}` }))} />
        <Input label="Shop gets per pack (₹)" inputMode="decimal" value={packPrice} onChange={(e) => setPackPrice(e.target.value)} />
        <Select label="Rider" value={agentId} onChange={(e) => setAgentId(e.target.value)} options={s.agents.map((a) => ({ value: String(a.id), label: a.name }))} />
      </div>
      <Button className="mt" loading={busy} disabled={!changed || !(n(packPrice) > 0) || !agentId} onClick={() => onSave({ shop_id: Number(shopId), shop_pack_price: n(packPrice), agent_id: Number(agentId) })}>Save</Button>
    </details>
  );
}

function StopDialog({ open, s, onClose, onStop }) {
  const per = n(s.price) / s.deliveries_planned;
  const fair = Math.round(per * s.counts.left);
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState('');
  return (
    <Modal open={open} title={`Stop ${s.sub_no}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Back</Button>
        <Button variant="danger" disabled={reason.trim().length < 3 || n(refund) < 0 || n(refund) > n(s.price)} onClick={() => { onStop({ reason: reason.trim(), refund: n(refund) }); onClose(); }}>Stop plan</Button></>}>
      <div className="stack">
        <p className="small">All mornings from tomorrow are stopped. {s.counts.left} mornings are left — {money(per, { exact: true })} each = <b>{money(fair)}</b> fair money back.</p>
        <Input label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer is moving to another city" />
        <Input label="Money back to the customer (₹)" inputMode="decimal" value={refund} placeholder={String(fair)} onChange={(e) => setRefund(e.target.value)} hint={`Between ₹0 and ${money(s.price)}`} />
      </div>
    </Modal>
  );
}

/** Today's / tomorrow's morning list for the whole city */
function Drops() {
  const [day, setDay] = useState('today');
  const st = useData(() => api.get(`/admin/subscription-drops?day=${day}`), [day], { pollMs: 30000 });
  return (
    <>
      <Segmented value={day} onChange={setDay} options={[{ value: 'today', label: 'Today' }, { value: 'tomorrow', label: 'Tomorrow' }]} />
      <Async state={st}>
        {(d) => (d.drops.length ? (
          <div className="card">
            <div className="card-head"><h3>{fmtDay(d.day)} · {d.drops.length} packs</h3>
              <span className="small muted">{d.drops.filter((x) => x.status === 'delivered').length} delivered · {d.drops.filter((x) => x.status === 'packed').length} packed</span></div>
            <DataTable rows={d.drops} columns={[
              { key: 'time_slot', label: 'Time' },
              { key: 'sub_no', label: 'Plan', render: (x) => <b className="nowrap">{x.sub_no}</b> },
              { key: 'customer_name', label: 'Customer', render: (x) => <span>{x.customer_name}<div className="muted small">{x.address.line1}</div></span> },
              { key: 'items', label: 'Flowers', render: (x) => <span className="small">{x.items.map((i) => `${i.name} ${subQty(i.quantity, i)}`).join(', ')}</span> },
              { key: 'shop_name', label: 'Shop' },
              { key: 'agent_name', label: 'Rider', render: (x) => x.agent_name || <Badge tone="red">No rider</Badge> },
              { key: 'status', label: 'Status', render: (x) => <DropStatus status={x.status} /> },
            ]} />
          </div>
        ) : <Empty icon="🌅" title={`No packs ${day}`}>Active plans show their mornings here.</Empty>)}
      </Async>
    </>
  );
}

/** Manager pays a shop what it earned for subscription packs */
function PayShopDialog({ shop, onClose, onPaid }) {
  const [amount, setAmount] = useState(String(Number(shop.due)));
  const [method, setMethod] = useState('upi');
  const [reference, setReference] = useState('');
  const [run, busy] = useAction();
  return (
    <Modal open title={`Pay ${shop.shop_name}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={busy} disabled={!(n(amount) > 0) || n(amount) > n(shop.due)} onClick={() => run(async () => {
          await api.post('/admin/subscription-payouts', { shop_id: shop.shop_id, amount: n(amount), method, reference: reference.trim() || null });
          onPaid();
        }, 'Payment to the shop recorded')}>Record payment</Button></>}>
      <div className="stack">
        <p className="small">{shop.shop_name} delivered {shop.packs_all} packs, earned {money(shop.earned_all, { exact: true })}, already paid {money(shop.paid_all, { exact: true })}. <b>Due {money(shop.due, { exact: true })}</b>.</p>
        <Input label="Amount (₹)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Select label="Paid by" value={method} onChange={(e) => setMethod(e.target.value)} options={[{ value: 'upi', label: 'UPI' }, { value: 'bank', label: 'Bank transfer' }, { value: 'cash', label: 'Cash' }]} />
        <Input label="Reference (UTR / note)" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} />
      </div>
    </Modal>
  );
}
