import { useTitle } from '@phoolwala/shared/shell.jsx';
import { OrdersBrowser, OrderDrawer as SharedDrawer } from '@phoolwala/shared/console.jsx';
import { api } from '../api.js';

export function OrderDrawer({ id, onClose }) {
  return <SharedDrawer api={api} base="/admin" id={id} onClose={onClose} manage />;
}

export default function Orders() {
  useTitle('Orders');
  return <OrdersBrowser api={api} base="/admin" manage initialStatus="open" />;
}
