import { useTitle } from '@phoolwala/shared/shell.jsx';
import { CollectionsPage } from '@phoolwala/shared/console.jsx';
import { api } from '../api.js';

export default function Collections({ franchises }) {
  useTitle('Cash & UPI collections · all cities');
  return <CollectionsPage api={api} base="/super" franchises={franchises} />;
}
