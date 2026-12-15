import { useTitle, useSession } from '@phoolwala/shared/shell.jsx';
import { ReportsPage } from '@phoolwala/shared/console.jsx';
import { SubsReport } from '@phoolwala/shared/subscriptions.jsx';
import { api } from '../api.js';

export default function Reports() {
  const { user } = useSession();
  useTitle(`Reports · ${user.franchise_name}`);
  return (
    <div className="stack">
      <ReportsPage api={api} path="/admin/reports" filePrefix={`phoolwala_${user.franchise_code}`} />
      <h2 className="mt">🌼 Daily flower subscriptions</h2>
      <SubsReport api={api} path="/admin/subscriptions-report" filePrefix={`phoolwala_${user.franchise_code}`} />
    </div>
  );
}
