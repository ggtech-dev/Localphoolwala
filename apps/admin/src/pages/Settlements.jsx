import { useState } from 'react';
import { Async, Button, DataTable, Input, Modal, Segmented, Select, Stat, Badge, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle, useSession } from '@phoolwala/shared/shell.jsx';
import { money, fmtDateTime } from '@phoolwala/shared/format.js';
import { api } from '../api.js';

const n = (v) => Number(v) || 0;

export default function Settlements() {
  useTitle('Settlements');
  const { user } = useSession();
  const manager = user.role === 'manager';
  const [tab, setTab] = useState('partners');
  const [dialog, setDialog] = useState(null); // { type: 'deposit'|'payout', party_type, party_id, name, max }
  const st = useData(() => api.get('/admin/settlements'), []);
  return (
    <Async state={st}>
      {({ shops, agents, payouts, deposits }) => (
        <div className="stack">
          <div className="stats">
            <Stat accent label="Cash with partners" value={money(agents.reduce((s, a) => s + n(a.cash_in_hand), 0), { exact: true })} sub="cash collected at the door, not yet handed over (UPI goes to the city account)" icon="wallet" />
            <Stat label="Due to shops" value={money(shops.reduce((s, x) => s + n(x.balance_due), 0), { exact: true })} sub="earned minus paid, all time" icon="store" />
            <Stat label="Due to partners" value={money(agents.reduce((s, a) => s + n(a.balance_due), 0), { exact: true })} sub="delivery pay minus paid" icon="bike" />
          </div>
          {!manager && <div className="alert">You can view settlements. Only the city manager can record deposits and payouts.</div>}
          <Segmented value={tab} onChange={setTab} options={[
            { value: 'partners', label: 'Delivery partners' }, { value: 'shops', label: 'Shops' },
            { value: 'deposits', label: `Cash deposits (${deposits.length})` }, { value: 'payouts', label: `Payouts (${payouts.length})` },
          ]} />

          {tab === 'partners' && (
            <DataTable rowKey="agent_id" rows={agents} columns={[
              { key: 'name', label: 'Partner', render: (a) => <><b>{a.name}</b> <span className="tiny muted">{a.code}</span></> },
              { key: 'cash_collected_all_time', label: 'Cash collected (cash only)', num: true, render: (a) => money(a.cash_collected_all_time, { exact: true }) },
              { key: 'cash_deposited_all_time', label: 'Deposited', num: true, render: (a) => money(a.cash_deposited_all_time, { exact: true }) },
              { key: 'cash_in_hand', label: 'Cash in hand', num: true, render: (a) => <b>{money(a.cash_in_hand, { exact: true })}</b> },
              { key: 'earned_all_time', label: 'Earned', num: true, render: (a) => money(a.earned_all_time, { exact: true }) },
              { key: 'paid_all_time', label: 'Paid', num: true, render: (a) => money(a.paid_all_time, { exact: true }) },
              { key: 'balance_due', label: 'To pay', num: true, render: (a) => <b>{money(a.balance_due, { exact: true })}</b> },
              { key: 'act', label: '', noSort: true, render: (a) => manager && (
                <div className="row nowrap" onClick={(e) => e.stopPropagation()}>
                  <Button size="sm" variant="secondary" disabled={n(a.cash_in_hand) <= 0} onClick={() => setDialog({ type: 'deposit', party_type: 'agent', party_id: a.agent_id, name: a.name, max: n(a.cash_in_hand) })}>Cash received</Button>
                  <Button size="sm" variant="secondary" disabled={n(a.balance_due) <= 0} onClick={() => setDialog({ type: 'payout', party_type: 'agent', party_id: a.agent_id, name: a.name, max: n(a.balance_due) })}>Pay</Button>
                </div>
              ) },
            ]} />
          )}

          {tab === 'shops' && (
            <DataTable rowKey="shop_id" rows={shops} columns={[
              { key: 'shop_name', label: 'Shop', render: (s) => <><b>{s.shop_name}</b> <span className="tiny muted">{s.code}</span></> },
              { key: 'earned_all_time', label: 'Earned (after commission)', num: true, render: (s) => money(s.earned_all_time, { exact: true }) },
              { key: 'paid_all_time', label: 'Paid', num: true, render: (s) => money(s.paid_all_time, { exact: true }) },
              { key: 'balance_due', label: 'To pay', num: true, render: (s) => <b>{money(s.balance_due, { exact: true })}</b> },
              { key: 'act', label: '', noSort: true, render: (s) => manager && <Button size="sm" variant="secondary" disabled={n(s.balance_due) <= 0} onClick={() => setDialog({ type: 'payout', party_type: 'shop', party_id: s.shop_id, name: s.shop_name, max: n(s.balance_due) })}>Pay</Button> },
            ]} />
          )}

          {tab === 'deposits' && (
            <DataTable rows={deposits} empty="No cash deposits yet" columns={[
              { key: 'created_at', label: 'When', render: (d) => fmtDateTime(d.created_at) },
              { key: 'agent_name', label: 'Partner' },
              { key: 'amount', label: 'Amount', num: true, render: (d) => money(d.amount, { exact: true }) },
              { key: 'note', label: 'Note' },
              { key: 'recorded_by_name', label: 'Recorded by' },
            ]} />
          )}

          {tab === 'payouts' && (
            <DataTable rows={payouts} empty="No payouts yet" columns={[
              { key: 'created_at', label: 'When', render: (p) => fmtDateTime(p.created_at) },
              { key: 'party_type', label: 'To', render: (p) => <><Badge tone={p.party_type === 'shop' ? 'green' : 'blue'}>{p.party_type === 'shop' ? 'Shop' : 'Partner'}</Badge> {p.party_name}</> },
              { key: 'amount', label: 'Amount', num: true, render: (p) => money(p.amount, { exact: true }) },
              { key: 'method', label: 'Method', render: (p) => p.method.toUpperCase() },
              { key: 'reference', label: 'Reference' },
              { key: 'recorded_by_name', label: 'Recorded by' },
            ]} />
          )}

          <SettleDialog d={dialog} onClose={() => setDialog(null)} onDone={() => { setDialog(null); st.reload(); }} />
        </div>
      )}
    </Async>
  );
}

function SettleDialog({ d, onClose, onDone }) {
  const [f, setF] = useState({ amount: '', method: 'upi', reference: '', note: '' });
  const [run, busy] = useAction();
  if (!d) return null;
  const deposit = d.type === 'deposit';
  const amount = f.amount === '' ? d.max : Number(f.amount);
  const submit = () => run(async () => {
    if (deposit) await api.post('/admin/cash-deposits', { agent_id: d.party_id, amount, note: f.note || undefined });
    else await api.post('/admin/payouts', { party_type: d.party_type, party_id: d.party_id, amount, method: f.method, reference: f.reference || undefined, note: f.note || undefined });
    setF({ amount: '', method: 'upi', reference: '', note: '' });
    onDone();
  }, deposit ? 'Cash deposit recorded' : 'Payout recorded');
  return (
    <Modal open title={deposit ? `Cash received from ${d.name}` : `Pay ${d.name}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Back</Button><Button loading={busy} disabled={!(amount > 0 && amount <= d.max)} onClick={submit}>Record {money(amount, { exact: true })}</Button></>}>
      <div className="stack">
        <div className="alert">{deposit ? `${d.name} is holding ${money(d.max, { exact: true })} in cash.` : `${money(d.max, { exact: true })} is due to ${d.name}.`}</div>
        <Input label="Amount (₹)" type="number" min="1" step="0.01" max={d.max} placeholder={String(d.max)} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} hint="Leave empty for the full amount" />
        {!deposit && (
          <div className="form-grid">
            <Select label="Paid by" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} options={[{ value: 'upi', label: 'UPI' }, { value: 'bank', label: 'Bank transfer' }, { value: 'cash', label: 'Cash' }]} />
            <Input label="Reference / UTR" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
          </div>
        )}
        <Input label="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
    </Modal>
  );
}
