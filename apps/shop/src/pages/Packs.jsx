import { useState } from 'react';
import { Async, Badge, Button, Empty, Segmented, useAction } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { money, fmtDay } from '@phoolwala/shared/format.js';
import { DropStatus, subQty } from '@phoolwala/shared/subscriptions.jsx';
import { api } from '../api.js';
import { useT, tr } from '@phoolwala/shared/i18n.jsx';

/**
 * Daily pooja-flower packs for LocalPhoolwala monthly customers. The city team agreed the price per pack with
 * the shop on the phone. Each morning: make the packs, tap "Packed"; the rider picks them up.
 * The shop earns its price for every pack DELIVERED; the city pays it (see "Money for packs").
 */
export default function Packs() {
  const [day, setDay] = useState('today');
  const [run, busy] = useAction();
  const st = useData(() => api.get(`/shop/subscription-packs?day=${day}`), [day], { pollMs: 30000 });
  return (
    <div className="stack" style={{ maxWidth: 640, margin: '0 auto' }}>
      <h1 style={{ margin: 0 }}>{tr('Daily pooja packs')}</h1>
      <p className="small muted" style={{ margin: 0 }}>{tr('Monthly customers of LocalPhoolwala. Make each pack fresh in the morning and tap Packed — the rider collects it.')}</p>
      <Segmented value={day} onChange={setDay} options={[{ value: 'today', label: tr('Today') }, { value: 'tomorrow', label: tr('Tomorrow') }]} />
      <Async state={st}>
        {(d) => (
          <>
            <div className="grid-2">
              <div className="card"><div className="tiny muted strong">{day === 'today' ? tr('PACKS TODAY') : tr('PACKS TOMORROW')}</div><div className="h2" style={{ margin: 0 }}>{d.drops.length}</div>
                <div className="small muted">{fmtDay(d.day)} · {tr('tomorrow')} {d.totals.tomorrow}</div></div>
              <div className="card"><div className="tiny muted strong">{tr('MONEY FOR PACKS')}</div><div className="h2" style={{ margin: 0 }}>{money(d.totals.due, { exact: true })}</div>
                <div className="small muted">{tr('due · {n} delivered = {earned}, paid {paid}', { n: d.totals.delivered, earned: money(d.totals.earned, { exact: true }), paid: money(d.totals.paid, { exact: true }) })}</div></div>
            </div>
            {d.need.length > 0 && (
              <div className="card">
                <h3 style={{ marginTop: 0 }}>{day === 'today' ? tr('Keep ready for today') : tr('Keep ready for tomorrow')}</h3>
                <ul className="small" style={{ margin: 0, paddingLeft: '1.1rem' }}>
                  {d.need.map((i) => <li key={i.product_id}>{i.name} <b>{subQty(i.quantity, i)}</b></li>)}
                </ul>
              </div>
            )}
            {d.drops.length ? d.drops.map((x) => (
              <div key={x.id} className="card stack" style={{ gap: '.4rem' }}>
                <div className="row between">
                  <b>{x.time_slot} · {x.sub_no}</b>
                  <DropStatus status={x.status} />
                </div>
                <div className="small">{x.customer_name} · <span className="muted">{x.address.line1}{x.address.landmark ? `, ${x.address.landmark}` : ''}</span></div>
                <ul className="small" style={{ margin: 0, paddingLeft: '1.1rem' }}>{x.items.map((i) => <li key={i.product_id}>{i.name} <b>{subQty(i.quantity, i)}</b></li>)}</ul>
                <div className="row between">
                  <span className="small muted">{tr('You get {amount}', { amount: money(x.shop_amount, { exact: true }) })} · {tr('rider')} {x.agent_name || <Badge tone="red">{tr('not set')}</Badge>}</span>
                  {day === 'today' && x.status === 'planned' && (
                    <Button size="sm" loading={busy} onClick={() => run(() => api.post(`/shop/subscription-packs/${x.id}/packed`).then(st.reload), tr('Marked packed'))}>✓ {tr('Packed')}</Button>
                  )}
                </div>
              </div>
            )) : <Empty icon="🌼" title={day === 'today' ? tr('No packs today') : tr('No packs tomorrow')}>{tr('When the city team gives you monthly customers, their packs show here.')}</Empty>}
          </>
        )}
      </Async>
    </div>
  );
}
