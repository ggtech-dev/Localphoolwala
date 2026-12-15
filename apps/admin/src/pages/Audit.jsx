import { Async } from '@phoolwala/shared/ui.jsx';
import { useData } from '@phoolwala/shared/hooks.js';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { AuditTable } from '@phoolwala/shared/console.jsx';
import { api } from '../api.js';

export default function Audit() {
  useTitle('Activity log');
  const st = useData(() => api.get('/admin/audit'), []);
  return <Async state={st}>{(rows) => <AuditTable rows={rows} />}</Async>;
}
