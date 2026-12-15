import { useTitle } from '@phoolwala/shared/shell.jsx';
import { ReportsPage } from '@phoolwala/shared/console.jsx';
import { SubsReport } from '@phoolwala/shared/subscriptions.jsx';
import { api } from '../api.js';

export default function Reports({ franchises }) {
  useTitle('Reports · head office');
  return (
    <div className="stack">
      <ReportsPage api={api} path="/super/reports" franchises={franchises} filePrefix="phoolwala_hq" />
      <h2 className="mt">🌼 Daily flower subscriptions</h2>
      <SubsReport api={api} path="/super/subscriptions-report" franchises={franchises} filePrefix="phoolwala_hq" />
    </div>
  );
}
