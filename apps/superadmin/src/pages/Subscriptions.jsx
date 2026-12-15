import { useState } from 'react';
import { Async, DataTable, Empty, Modal, Loading, ErrorBox, Segmented, Badge } from '@phoolwala/shared/ui.jsx';
import { CityTabs } from '@phoolwala/shared/console.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { money, fmtDay, fmtDateTime } from '@phoolwala/shared/format.js';
import { SubStatus, SubFacts, SubsReport, DropStatus, subColumns } from '@phoolwala/shared/subscriptions.jsx';
import { api } from '../api.js';

/** Head office: every city's daily-flower plans (read-only; the city teams handle them) */
export default function Subscriptions({ franchises }) {
  useTitle('Daily flower subscriptions · all cities');
  const [view, setView] = useState('plans');
  const [fid, setFid] = useState('');
  const [status, setStatus] = useState('all');
  const [open, setOpen] = useState(null);
  const qs = new URLSearchParams({ status, ...(fid ? { franchise_id: fid } : {}) });
  const st = useData(() => api.get(`/super/subscriptions?${qs}`), [qs.toString()], { pollMs: 30000 });
  return (
    <div className="stack">
      <div className="alert">🌼 Monthly daily-pooja-flower plans. City teams send the price, take the payment (UPI or cash) and activate; here you see every city and the money.</div>
      <Segmented value={view} onChange={setView} options={[{ value: 'plans', label: 'Plans' }, { value: 'report', label: 'Report' }]} />
      {view === 'report' ? <SubsReport api={api} path="/super/subscriptions-report" franchises={franchises} filePrefix="phoolwala_hq" /> : (
        <>
          <div className="row wrap between">
            <Segmented value={status} onChange={setStatus} options={[
              { value: 'all', label: 'All' }, { value: 'open', label: 'Waiting on city team' }, { value: 'active', label: 'Active' },
              { value: 'completed', label: 'Finished' }, { value: 'stopped', label: 'Stopped' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'declined', label: 'Declined' },
            ]} />
            <CityTabs franchises={franchises} value={fid} onChange={setFid} />
          </div>
          <Async state={st}>
            {(rows) => (rows.length
              ? <DataTable rows={rows} onRowClick={(s) => setOpen(s.id)} columns={subColumns({ showCity: !fid })}
                  footer={{ sub_no: `${rows.length} plans`, price: money(rows.reduce((t, s) => t + (Number(s.price) || 0), 0)) }} />
              : <Empty icon="🌼" title="No plans here" />)}
          </Async>
        </>
      )}
      <SubView id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function SubView({ id, onClose }) {
  const st = useData(() => (id ? api.get(`/super/subscriptions/${id}`) : Promise.resolve(null)), [id]);
  const s = st.data;
  return (
    <Modal open={Boolean(id)} wide title={s ? `${s.sub_no} · ${s.title} · ${s.franchise_name}` : 'Subscription'} onClose={onClose}>
      {!s && st.loading && <Loading />}
      {!s && st.error && <ErrorBox error={st.error} onRetry={st.reload} />}
      {s && (
        <div className="stack">
          <div className="row wrap between">
            <div className="row wrap"><SubStatus s={s} /><Badge>{s.counts.delivered} delivered · {s.counts.left} left · {s.counts.skipped} skipped · {s.counts.missed} missed</Badge></div>
            <span className="muted small">Sent {fmtDateTime(s.created_at)}{s.shop_name ? ` · shop ${s.shop_name}` : ''}{s.agent_name ? ` · rider ${s.agent_name}` : ''}</span>
          </div>
          <SubFacts s={s} team={false} />
          {s.deliveries.length > 0 && (
            <DataTable rows={s.deliveries} columns={[
              { key: 'day', label: 'Day', render: (d) => fmtDay(d.day) },
              { key: 'status', label: 'Status', render: (d) => <DropStatus status={d.status} /> },
              { key: 'shop_name', label: 'Shop' }, { key: 'agent_name', label: 'Rider' },
              { key: 'shop_amount', label: 'Shop gets', num: true, render: (d) => money(d.shop_amount, { exact: true }) },
              { key: 'note', label: 'Note', render: (d) => <span className="small">{d.note || ''}</span> },
            ]} />
          )}
        </div>
      )}
    </Modal>
  );
}
