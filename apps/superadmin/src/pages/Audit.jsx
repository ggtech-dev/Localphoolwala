import { useState } from 'react';
import { Async, Select } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { AuditTable, CityTabs } from '@phoolwala/shared/console.jsx';
import { api } from '../api.js';

export default function Audit({ franchises }) {
  useTitle('Activity log');
  const [fid, setFid] = useState('');
  const st = useData(() => api.get(`/super/audit${fid ? `?franchise_id=${fid}` : ''}`), [fid]);
  return (
    <div className="stack">
      <div className="row"><CityTabs franchises={franchises} value={fid} onChange={setFid} /></div>
      <Async state={st}>{(rows) => <AuditTable rows={rows} showCity />}</Async>
    </div>
  );
}
