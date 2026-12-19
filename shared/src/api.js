import { shrinkImage } from './image.js';

// Small fetch wrapper. Each app keeps its own token under its own storage key,
// so being signed in to the shop app never signs you in to the admin console.

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function createApi(storageKey) {
  const listeners = new Set();
  const getToken = () => localStorage.getItem(storageKey);
  const setToken = (t) => {
    if (t) localStorage.setItem(storageKey, t); else localStorage.removeItem(storageKey);
    listeners.forEach((fn) => fn(t));
  };

  async function request(method, path, body, { raw = false } = {}) {
    const token = getToken();
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    let res;
    try {
      res = await fetch(`/api${path}`, {
        method,
        headers: { ...(isForm ? {} : body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, 'No internet connection. Please check and try again.');
    }
    if (raw) {
      if (!res.ok) throw new ApiError(res.status, 'Could not open the file');
      return res;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && token) setToken(null);   // session ended → back to sign-in
      throw new ApiError(res.status, data.error || 'Something went wrong', data.details);
    }
    return data;
  }

  return {
    get: (p) => request('GET', p),
    post: (p, b = {}) => request('POST', p, b),
    put: (p, b = {}) => request('PUT', p, b),
    del: (p, b) => request('DELETE', p, b),
    upload: async (p, file) => { const fd = new FormData(); fd.append('file', await shrinkImage(file)); return request('POST', p, fd); },
    /** A private document (licence, ID …) as a Blob, fetched with the signed-in token: shown in the photo viewer */
    fetchFile: async (url) => (await request('GET', url.replace(/^\/api/, ''), undefined, { raw: true })).blob(),
    /** Open a private document (licence, ID …) in a new tab using the signed-in token */
    async openFile(url) {
      const w = window.open('', '_blank');
      try {
        const res = await request('GET', url.replace(/^\/api/, ''), undefined, { raw: true });
        const blob = await res.blob();
        w.location.href = URL.createObjectURL(blob);
      } catch (e) { w?.close(); throw e; }
    },
    getToken,
    setToken,
    onToken: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
