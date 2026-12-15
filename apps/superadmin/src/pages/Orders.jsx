import { useState } from 'react';
import { useTitle } from '@phoolwala/shared/shell.jsx';
import { OrdersBrowser } from '@phoolwala/shared/console.jsx';
import { api } from '../api.js';

export default function Orders({ franchises }) {
  const [city, setCity] = useState(null);
  useTitle(city ? `Orders · ${city.name}` : 'Orders · all cities');
  return <OrdersBrowser api={api} base="/super" franchises={franchises} initialStatus="all" onCity={setCity} />;
}
