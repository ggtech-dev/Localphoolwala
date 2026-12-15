import { useTitle, useSession } from '@phoolwala/shared/shell.jsx';
import { CollectionsPage } from '@phoolwala/shared/console.jsx';
import { api } from '../api.js';

export default function Collections({ onChange }) {
  const { user } = useSession();
  useTitle(`Cash & UPI collections · ${user.franchise_name}`);
  const manager = user.role === 'manager';
  return (
    <div className="stack">
      {!manager && <div className="alert">You can see collections. Only the city manager can tick UPI payments as verified.</div>}
      <CollectionsPage api={api} base="/admin" canVerify={manager} onVerified={onChange} />
    </div>
  );
}
