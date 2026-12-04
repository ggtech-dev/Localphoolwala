import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useLoad, Loading, ErrorMsg, useAction, DeptTabs } from '../core.jsx';
import { addDays, dayLabel } from '../format.js';

function todayIST() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export default function InventoryPage() {
  const today = todayIST();
  const [department, setDepartment] = useState('flowers');
  const [date, setDate] = useState(today);
  const inv = useLoad(`/inventory?department=${department}&date=${date}`);
  const [edits, setEdits] = useState({});
  const { busy, run } = useAction();
  useEffect(() => { setEdits({}); }, [department, date]);

  const rowVal = (r) => edits[r.id] || {
    stock_qty: r.has_entry ? Number(r.stock_qty) : Number(r.default_daily_stock ?? 0),
    is_sold_out: Boolean(r.is_sold_out),
  };
  const change = (r, k, v) => setEdits((e) => ({ ...e, [r.id]: { ...rowVal(r), [k]: v } }));
  const dirty = Object.keys(edits).length;

  const save = async () => {
    const items = Object.entries(edits).map(([id, v]) => ({ product_id: Number(id), stock_qty: Number(v.stock_qty) || 0, is_sold_out: v.is_sold_out }));
    if (await run(() => api('/inventory', { method: 'PUT', body: { date, items } }), `Stock saved for ${dayLabel(date, today)}`)) {
      setEdits({});
      inv.reload();
    }
  };
  const copyToTomorrow = async () => {
    const to = addDays(date, 1);
    if (!window.confirm(`Copy these stock levels to ${dayLabel(to, today)}?`)) return;
    const r = await run(() => api('/inventory/copy', { method: 'POST', body: { from: date, to, department } }));
    if (r) { setDate(to); }
  };

  return (
    <div>
      <div className="page-head">
        <h1>Stock by date</h1>
        <div className="row-gap">
          <button className="btn btn-ghost" onClick={copyToTomorrow} disabled={busy || dirty > 0}>Copy to next day</button>
          <button className="btn btn-primary" onClick={save} disabled={busy || !dirty}>Save {dirty ? `(${dirty})` : ''}</button>
        </div>
      </div>
      <DeptTabs value={department} onChange={setDepartment} />
      <div className="toolbar">
        {[0, 1, 2, 3].map((n) => {
          const d = addDays(today, n);
          return <button key={d} className={`chip ${date === d ? 'on' : ''}`} onClick={() => setDate(d)}>{dayLabel(d, today)}</button>;
        })}
        <input type="date" value={date} min={today} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Stock date" />
      </div>
      <p className="small muted">Flowers are perishable: set how much you can sell on each date. Without an entry, the product’s default daily stock is used. Sold counts include all open orders for that delivery date.</p>
      {inv.loading && !inv.data ? <Loading /> : inv.error ? <ErrorMsg error={inv.error} /> : (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th /><th>Product</th><th>Stock for day</th><th>Sold</th><th>Left</th><th>Sold out</th></tr></thead>
            <tbody>
              {inv.data.items.map((r) => {
                const v = rowVal(r);
                const sold = Number(r.sold_qty || 0);
                const left = r.track_stock ? (v.is_sold_out ? 0 : Math.max(0, Number(v.stock_qty) - sold)) : null;
                return (
                  <tr key={r.id} className={`${!r.is_active ? 'row-muted' : ''} ${edits[r.id] ? 'row-edited' : ''}`}>
                    <td>{r.image_url ? <img src={r.image_url} alt="" className="thumb" /> : null}</td>
                    <td><strong>{r.name}</strong><div className="small muted">{r.unit_label || r.unit}{!r.has_entry && r.track_stock ? ' · using default' : ''}{!r.is_available ? ' · marked sold out on product' : ''}</div></td>
                    <td>{r.track_stock ? <input type="number" min={sold} step="0.25" className="w-90" value={v.stock_qty} onChange={(e) => change(r, 'stock_qty', e.target.value)} aria-label={`Stock for ${r.name}`} /> : <span className="muted small">not tracked</span>}</td>
                    <td>{r.track_stock ? sold : '—'}</td>
                    <td>{left === null ? '∞' : <strong className={left <= Number(r.low_stock_threshold) ? 'warn' : 'ok'}>{left}</strong>}</td>
                    <td><input type="checkbox" checked={v.is_sold_out} onChange={(e) => change(r, 'is_sold_out', e.target.checked)} aria-label={`Sold out ${r.name}`} disabled={!r.track_stock} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
